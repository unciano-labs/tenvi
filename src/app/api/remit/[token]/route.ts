import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/server';
import { WEBSITE_ID } from '@/lib/constants';
import { checkRateLimit, getClientIp } from '@/lib/security/rateLimit';
import { validateUploadedPaymentImage } from '@/lib/security/imageValidation';
import {
  parsePaymentScreenshotWithGemini,
  normalizeReferenceNumber,
  evaluateRemittanceFlags,
  buildRemittanceTransactionNote,
  mapProviderToPaymentMethod,
} from '@/lib/ai/remittanceParser';

function hashUploadToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    if (!token || token.length < 16) {
      return NextResponse.json({ error: 'Invalid upload link.' }, { status: 404 });
    }

    const clientIp = await getClientIp();
    const ipLimit = await checkRateLimit(`remit_ip:${clientIp}`, 20, 3600);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: `Too many upload attempts. Please wait ${ipLimit.resetInSeconds}s and try again.` },
        { status: 429 }
      );
    }

    const admin = createAdminClient();
    const tokenHash = hashUploadToken(token);

    const { data: link, error: linkErr } = await admin
      .from('bili_property_upload_links')
      .select(`
        id,
        website_id,
        user_id,
        property_id,
        is_active,
        stale_threshold_hours,
        property:bili_properties(
          id,
          name,
          identifier,
          expected_income_daily,
          deleted_at
        )
      `)
      .eq('website_id', WEBSITE_ID)
      .eq('token_hash', tokenHash)
      .is('deleted_at', null)
      .maybeSingle();

    const linkedProp = Array.isArray(link?.property) ? link?.property[0] : link?.property;
    if (linkErr || !link || !linkedProp || linkedProp.deleted_at) {
      return NextResponse.json(
        { error: 'This upload link is invalid or has been revoked.' },
        { status: 404 }
      );
    }

    if (!link.is_active) {
      return NextResponse.json(
        { error: 'Uploads for this vehicle are currently paused by the operator.' },
        { status: 403 }
      );
    }

    const linkLimit = await checkRateLimit(`remit_link:${link.id}`, 15, 3600);
    if (!linkLimit.allowed) {
      return NextResponse.json(
        { error: 'Upload limit reached for this hour. Please try again shortly.' },
        { status: 429 }
      );
    }

    // Parse multipart form data
    const formData = await request.formData();
    const file = formData.get('file');
    const coveredDatesRaw = formData.get('coveredDates');
    const driverNoteRaw = formData.get('driverNote');

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'Please select a payment screenshot image to upload.' },
        { status: 400 }
      );
    }

    let coveredDates: string[] = [];
    if (typeof coveredDatesRaw === 'string') {
      try {
        const parsedDates = JSON.parse(coveredDatesRaw);
        if (Array.isArray(parsedDates)) {
          coveredDates = Array.from(
            new Set(
              parsedDates
                .map((d) => String(d).trim())
                .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
            )
          ).sort();
        }
      } catch {
        // fallback below
      }
    }

    if (coveredDates.length === 0 || coveredDates.length > 31) {
      return NextResponse.json(
        { error: 'Please choose 1 to 31 valid boundary dates (YYYY-MM-DD).' },
        { status: 400 }
      );
    }

    const driverNote =
      typeof driverNoteRaw === 'string' ? driverNoteRaw.trim().slice(0, 240) || null : null;

    // 1. Strict magic-byte binary image check + SHA-256 fingerprint
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const imgCheck = validateUploadedPaymentImage(buffer, file.type);

    if (!imgCheck.valid) {
      return NextResponse.json({ error: imgCheck.error }, { status: 400 });
    }

    // 2. Reject exact file duplicates before calling Gemini Vision or Storage
    const { data: existingHashRow } = await admin
      .from('bili_property_remittances')
      .select('id, created_at, covered_dates')
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', link.user_id)
      .eq('file_sha256', imgCheck.sha256)
      .is('deleted_at', null)
      .maybeSingle();

    if (existingHashRow) {
      const prevDates = Array.isArray(existingHashRow.covered_dates)
        ? existingHashRow.covered_dates.join(', ')
        : 'an earlier boundary';
      return NextResponse.json(
        {
          error: `Duplicate screenshot detected: this exact image was already uploaded for ${prevDates}. Please upload a new payment receipt.`,
          code: 'DUPLICATE_IMAGE',
        },
        { status: 409 }
      );
    }

    // 3. Parse payment receipt with Gemini Vision
    let visionRes;
    try {
      visionRes = await parsePaymentScreenshotWithGemini({
        buffer,
        mimeType: imgCheck.mime,
        propertyName: linkedProp.name,
        expectedDailyAmount: Number(linkedProp.expected_income_daily || 0) || null,
      });

      // Meter AI usage under the asset owner's quota
      await admin.from('bili_ai_usage').insert({
        website_id: WEBSITE_ID,
        user_id: link.user_id,
        feature: 'statement_vision',
        model: visionRes.model,
        input_tokens: visionRes.inputTokens,
        output_tokens: visionRes.outputTokens,
        total_tokens: visionRes.inputTokens + visionRes.outputTokens,
        status: 'success',
        latency_ms: visionRes.latencyMs,
      });
    } catch (aiErr: any) {
      await admin.from('bili_ai_usage').insert({
        website_id: WEBSITE_ID,
        user_id: link.user_id,
        feature: 'statement_vision',
        status: 'error',
        error_message: aiErr?.message || 'Driver receipt parsing error',
      });
      return NextResponse.json(
        { error: 'Unable to read the payment receipt right now. Please try again cleanly.' },
        { status: 502 }
      );
    }

    const parsed = visionRes.parsed;

    if (!parsed.isPaymentScreenshot) {
      return NextResponse.json(
        {
          error:
            'The uploaded image does not look like a GrabPay, GCash, or bank payment receipt. Please upload the actual payment confirmation screenshot.',
        },
        { status: 422 }
      );
    }

    if (parsed.transferStatus === 'failed') {
      return NextResponse.json(
        {
          error:
            'This receipt shows a failed transfer. Please upload a completed payment screenshot.',
        },
        { status: 422 }
      );
    }

    if (!parsed.amount || parsed.amount <= 0) {
      return NextResponse.json(
        {
          error:
            'Could not read a valid PHP amount from the screenshot. Please upload a clearer, uncropped receipt.',
        },
        { status: 422 }
      );
    }

    // 4. Reject reused Reference Numbers & exact same provider+amount+timestamp receipts
    const normalizedRef = normalizeReferenceNumber(parsed.referenceNumber);

    if (normalizedRef && normalizedRef.length >= 6) {
      const { data: dupRefRow } = await admin
        .from('bili_property_remittances')
        .select('id, covered_dates, reference_number')
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', link.user_id)
        .eq('reference_number', normalizedRef)
        .is('deleted_at', null)
        .maybeSingle();

      if (dupRefRow) {
        const prevDates = Array.isArray(dupRefRow.covered_dates)
          ? dupRefRow.covered_dates.join(', ')
          : 'an earlier entry';
        return NextResponse.json(
          {
            error: `Duplicate receipt detected: Reference No. ${normalizedRef} has already been submitted (${prevDates}). Reusing receipts is not allowed.`,
            code: 'DUPLICATE_REFERENCE',
          },
          { status: 409 }
        );
      }
    }

    let validReceiptIso: string | null = null;
    if (parsed.receiptDateTimeISO && !isNaN(Date.parse(parsed.receiptDateTimeISO))) {
      validReceiptIso = new Date(parsed.receiptDateTimeISO).toISOString();

      // Secondary catch for re-screenshotted/cropped duplicate missing Ref No.
      const { data: dupTimestampRow } = await admin
        .from('bili_property_remittances')
        .select('id, covered_dates')
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', link.user_id)
        .eq('provider', parsed.provider)
        .eq('parsed_amount', parsed.amount)
        .eq('receipt_timestamp', validReceiptIso)
        .is('deleted_at', null)
        .maybeSingle();

      if (dupTimestampRow) {
        return NextResponse.json(
          {
            error:
              'Duplicate receipt detected: a screenshot with the exact same payment amount and timestamp was already submitted.',
            code: 'DUPLICATE_RECEIPT',
          },
          { status: 409 }
        );
      }
    }

    // 5. Gather existing non-rejected covered dates for same-day multi-submission flag
    const { data: overlappingRows } = await admin
      .from('bili_property_remittances')
      .select('covered_dates')
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', link.user_id)
      .eq('property_id', link.property_id)
      .neq('verification_status', 'rejected')
      .overlaps('covered_dates', coveredDates)
      .is('deleted_at', null);

    const existingDatesCovered = (overlappingRows || []).flatMap((r) =>
      Array.isArray(r.covered_dates) ? r.covered_dates : []
    );

    const evaluation = evaluateRemittanceFlags({
      parsed,
      coveredDates,
      staleThresholdHours: link.stale_threshold_hours || 48,
      existingDatesCovered,
      expectedDailyAmount: Number(linkedProp.expected_income_daily || 0) || null,
    });

    // 6. Store original screenshot in private Storage bucket (bili-documents)
    const remittanceId = crypto.randomUUID();
    const storagePath = `${link.user_id}/${link.property_id}/remittances/${remittanceId}.${imgCheck.ext}`;

    const { error: uploadErr } = await admin.storage
      .from('bili-documents')
      .upload(storagePath, buffer, {
        contentType: imgCheck.mime,
        upsert: false,
      });

    if (uploadErr) {
      console.error('[remit upload] Storage upload failed:', uploadErr);
      return NextResponse.json(
        { error: 'Failed to save payment screenshot safely. Please try again.' },
        { status: 500 }
      );
    }

    // 7. Auto-log income transaction onto Asset Calendar
    const txNote = buildRemittanceTransactionNote({
      provider: parsed.provider,
      referenceNumber: normalizedRef,
      coveredDates,
      driverNote,
    });
    const paymentMethod = mapProviderToPaymentMethod(parsed.provider);

    const { data: txRecord, error: txErr } = await admin
      .from('bili_transactions')
      .insert({
        website_id: WEBSITE_ID,
        user_id: link.user_id,
        kind: 'income',
        amount: Number(parsed.amount.toFixed(2)),
        payment_method: paymentMethod,
        property_id: link.property_id,
        occurred_on: coveredDates[0],
        note: txNote,
      })
      .select('id')
      .single();

    if (txErr || !txRecord) {
      console.error('[remit upload] Transaction insert failed:', txErr);
      await admin.storage.from('bili-documents').remove([storagePath]);
      return NextResponse.json(
        { error: 'Failed to log payment onto the calendar. Please try again.' },
        { status: 500 }
      );
    }

    // 8. Save remittance record linked to transaction
    const { error: remitErr } = await admin.from('bili_property_remittances').insert({
      id: remittanceId,
      website_id: WEBSITE_ID,
      user_id: link.user_id,
      property_id: link.property_id,
      upload_link_id: link.id,
      transaction_id: txRecord.id,
      covered_dates: coveredDates,
      storage_path: storagePath,
      file_sha256: imgCheck.sha256,
      file_mime: imgCheck.mime,
      file_size: imgCheck.size,
      provider: parsed.provider,
      reference_number: normalizedRef,
      parsed_amount: Number(parsed.amount.toFixed(2)),
      receipt_timestamp: validReceiptIso,
      sender_name: parsed.senderName,
      recipient_hint: parsed.recipientHint,
      receipt_status: parsed.transferStatus,
      verification_status: 'pending_verification',
      flag_reasons: evaluation.flagReasons,
      driver_note: driverNote,
      ai_raw_json: parsed,
    });

    if (remitErr) {
      // Rollback transaction & storage object on unique-constraint race
      await admin.from('bili_transactions').update({ deleted_at: new Date().toISOString() }).eq('id', txRecord.id);
      await admin.storage.from('bili-documents').remove([storagePath]);

      if (remitErr.code === '23505') {
        return NextResponse.json(
          {
            error:
              'Duplicate receipt detected: this screenshot or Reference No. was already submitted.',
            code: 'DUPLICATE_RECEIPT',
          },
          { status: 409 }
        );
      }

      console.error('[remit upload] Remittance insert error:', remitErr);
      return NextResponse.json(
        { error: 'Failed to record submission details. Please try again.' },
        { status: 500 }
      );
    }

    // 9. Update link last_used_at & alert operator via in-app notification
    await Promise.allSettled([
      admin
        .from('bili_property_upload_links')
        .update({ last_used_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', link.id),
      admin.from('bili_in_app_notifications').insert({
        website_id: WEBSITE_ID,
        user_id: link.user_id,
        type: 'system',
        title: evaluation.isStale
          ? `Old Screenshot Flagged (${linkedProp.name})`
          : evaluation.flagReasons.length > 0
          ? `Driver Upload Flagged (${linkedProp.name})`
          : `New Driver Receipt (${linkedProp.name})`,
        message: `${parsed.provider.toUpperCase()} PHP ${parsed.amount.toLocaleString('en-PH', {
          minimumFractionDigits: 2,
        })} covering ${coveredDates.join(', ')}.${
          evaluation.isStale ? ' Flagged: receipt timestamp appears older than allowed.' : ''
        } Ready for manual verification.`,
        link: `/dashboard/properties/${link.property_id}`,
        is_read: false,
      }),
    ]);

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/properties');
    revalidatePath(`/dashboard/properties/${link.property_id}`);

    const warningMessages: string[] = [];
    if (evaluation.isStale) {
      warningMessages.push(
        `This screenshot appears to be from an older payment${
          validReceiptIso
            ? ` (${new Date(validReceiptIso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' })})`
            : ''
        }. It has been logged and flagged for operator manual verification.`
      );
    }
    if (evaluation.flagReasons.includes('multiple_submissions_same_date')) {
      warningMessages.push(
        'Another receipt already exists for one of these dates — the operator will verify both.'
      );
    }
    if (evaluation.flagReasons.includes('missing_reference_number')) {
      warningMessages.push(
        'Reference number was hard to read cleanly — the operator will verify the saved screenshot.'
      );
    }

    return NextResponse.json({
      success: true,
      remittanceId,
      provider: parsed.provider,
      amount: parsed.amount,
      referenceNumber: normalizedRef,
      receiptTimestamp: validReceiptIso,
      coveredDates,
      isStale: evaluation.isStale,
      flagReasons: evaluation.flagReasons,
      warningMessage: warningMessages.length > 0 ? warningMessages.join(' ') : null,
    });
  } catch (err: any) {
    console.error('[POST /api/remit/[token]] Unexpected error:', err);
    return NextResponse.json(
      { error: 'An unexpected error occurred while processing the screenshot.' },
      { status: 500 }
    );
  }
}
