'use server';

import crypto from 'node:crypto';
import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireWebsiteUser } from '@/lib/auth/guards';
import { APP_URL, WEBSITE_ID } from '@/lib/constants';
import { encryptAccessToken, decryptAccessToken } from '@/lib/security/tokenVault';
import {
  uploadLinkSettingsSchema,
  verifyRemittanceSchema,
} from '@/lib/validations/schemas';
import { buildRemittanceTransactionNote } from '@/lib/ai/remittanceParser';
import { logAuditEntry } from '@/lib/audit/logger';
import type { PropertyRemittance, PropertyUploadLink, RemittanceProvider } from '@/types';

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

async function resolveCurrentOrigin(): Promise<string> {
  try {
    const h = await headers();
    const forwardedHost = h.get('x-forwarded-host')?.split(',')[0]?.trim();
    const host = forwardedHost || h.get('host')?.trim();
    if (host) {
      const forwardedProto = h.get('x-forwarded-proto')?.split(',')[0]?.trim();
      const isLocal =
        host.startsWith('localhost') ||
        host.startsWith('127.0.0.1') ||
        host.startsWith('192.168.');
      const proto = forwardedProto || (isLocal ? 'http' : 'https');
      return `${proto}://${host}`;
    }
  } catch {
    // Non-request context fallback
  }
  return APP_URL;
}

export async function buildShareDetailsFromLink(
  encryptedToken: string
): Promise<{ sharePath?: string; shareUrl?: string }> {
  try {
    const raw = decryptAccessToken(encryptedToken);
    if (!raw) return {};
    const sharePath = `/remit/${raw}`;
    const origin = await resolveCurrentOrigin();
    return { sharePath, shareUrl: `${origin}${sharePath}` };
  } catch {
    return {};
  }
}

/**
 * Resolves signed URLs for saved driver receipt images inside the private bili-documents bucket.
 */
export async function resolveRemittanceSignedUrls(
  supabase: any,
  rows: any[]
): Promise<PropertyRemittance[]> {
  if (!rows || rows.length === 0) return [];
  return Promise.all(
    rows.map(async (row) => {
      let signedUrl: string | null = null;
      if (row.storage_path) {
        const { data } = await supabase.storage
          .from('bili-documents')
          .createSignedUrl(row.storage_path, 3600);
        signedUrl = data?.signedUrl || null;
      }
      return {
        ...row,
        signed_image_url: signedUrl,
      } as PropertyRemittance;
    })
  );
}

/**
 * Create, update, toggle, or regenerate an asset-scoped Driver Remittance Upload Link.
 */
export async function upsertPropertyUploadLinkAction(input: {
  propertyId: string;
  regenerate?: boolean;
  label?: string | null;
  isActive?: boolean;
  staleThresholdHours?: number;
}): Promise<{
  success: boolean;
  link?: PropertyUploadLink;
  error?: string;
}> {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { success: false, error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;

  const parsed = uploadLinkSettingsSchema.safeParse({
    propertyId: input.propertyId,
    label: input.label ?? null,
    isActive: input.isActive ?? true,
    staleThresholdHours: input.staleThresholdHours ?? 48,
  });

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || 'Invalid link settings.',
    };
  }

  const supabase = await createClient();
  const { propertyId, label, isActive, staleThresholdHours } = parsed.data;

  // Verify property ownership
  const { data: property, error: propErr } = await supabase
    .from('bili_properties')
    .select('id, name')
    .eq('id', propertyId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single();

  if (propErr || !property) {
    return { success: false, error: 'Property not found.' };
  }

  const { data: existing } = await supabase
    .from('bili_property_upload_links')
    .select('*')
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .eq('property_id', propertyId)
    .is('deleted_at', null)
    .maybeSingle();

  const nowIso = new Date().toISOString();

  if (existing && !input.regenerate) {
    const { data: updated, error: updErr } = await supabase
      .from('bili_property_upload_links')
      .update({
        label: label ?? existing.label,
        is_active: isActive,
        stale_threshold_hours: staleThresholdHours,
        updated_at: nowIso,
      })
      .eq('id', existing.id)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      return { success: false, error: 'Failed to update driver upload link settings.' };
    }

    const { sharePath, shareUrl } = await buildShareDetailsFromLink(updated.encrypted_token);
    revalidatePath(`/dashboard/properties/${propertyId}`);
    return {
      success: true,
      link: {
        id: updated.id,
        website_id: updated.website_id,
        user_id: updated.user_id,
        property_id: updated.property_id,
        label: updated.label,
        is_active: updated.is_active,
        stale_threshold_hours: updated.stale_threshold_hours,
        last_used_at: updated.last_used_at,
        created_at: updated.created_at,
        updated_at: updated.updated_at,
        share_path: sharePath,
        share_url: shareUrl,
      },
    };
  }

  if (existing && input.regenerate) {
    await supabase
      .from('bili_property_upload_links')
      .update({ deleted_at: nowIso, is_active: false, updated_at: nowIso })
      .eq('id', existing.id)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id);
  }

  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const encryptedToken = encryptAccessToken(rawToken);

  const { data: created, error: insErr } = await supabase
    .from('bili_property_upload_links')
    .insert({
      website_id: WEBSITE_ID,
      user_id: user.id,
      property_id: propertyId,
      token_hash: tokenHash,
      encrypted_token: encryptedToken,
      label: label ?? existing?.label ?? `${property.name} Driver`,
      is_active: isActive,
      stale_threshold_hours: staleThresholdHours,
    })
    .select('*')
    .single();

  if (insErr || !created) {
    console.error('Error creating property upload link:', insErr);
    return { success: false, error: 'Failed to generate driver upload link.' };
  }

  await logAuditEntry({
    userId: user.id,
    action: 'INSERT',
    entityType: 'property',
    entityId: propertyId,
    newData: {
      uploadLinkAction: input.regenerate ? 'regenerate' : 'create',
      linkId: created.id,
    },
  });

  revalidatePath(`/dashboard/properties/${propertyId}`);

  const sharePath = `/remit/${rawToken}`;
  const origin = await resolveCurrentOrigin();

  return {
    success: true,
    link: {
      id: created.id,
      website_id: created.website_id,
      user_id: created.user_id,
      property_id: created.property_id,
      label: created.label,
      is_active: created.is_active,
      stale_threshold_hours: created.stale_threshold_hours,
      last_used_at: created.last_used_at,
      created_at: created.created_at,
      updated_at: created.updated_at,
      share_path: sharePath,
      share_url: `${origin}${sharePath}`,
    },
  };
}

/**
 * Operator manually verifies (with optional amount/date adjustments) or rejects a driver remittance.
 * Rejecting soft-deletes the calendar transaction while keeping the file hash & Ref No. blocked.
 */
export async function verifyOrRejectRemittanceAction(input: {
  remittanceId: string;
  decision: 'verify' | 'reject';
  amount?: number;
  coveredDates?: string[];
  operatorNote?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { success: false, error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;

  const parsed = verifyRemittanceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || 'Invalid verification input.',
    };
  }

  const { remittanceId, decision, amount, coveredDates, operatorNote } = parsed.data;
  const supabase = await createClient();

  const { data: remittance, error: fetchErr } = await supabase
    .from('bili_property_remittances')
    .select('*')
    .eq('id', remittanceId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single();

  if (fetchErr || !remittance) {
    return { success: false, error: 'Remittance submission not found.' };
  }

  const nowIso = new Date().toISOString();

  if (decision === 'reject') {
    if (remittance.transaction_id) {
      await supabase
        .from('bili_transactions')
        .update({ deleted_at: nowIso })
        .eq('id', remittance.transaction_id)
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', user.id);
    }

    const { error: rejErr } = await supabase
      .from('bili_property_remittances')
      .update({
        verification_status: 'rejected',
        rejected_at: nowIso,
        operator_note: operatorNote?.trim() || null,
        updated_at: nowIso,
      })
      .eq('id', remittanceId)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id);

    if (rejErr) {
      return { success: false, error: 'Failed to reject remittance.' };
    }

    await logAuditEntry({
      userId: user.id,
      action: 'UPDATE',
      entityType: 'property',
      entityId: remittance.property_id,
      oldData: { verification_status: remittance.verification_status },
      newData: { remittanceId, verification_status: 'rejected', operatorNote },
    });

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/properties');
    revalidatePath(`/dashboard/properties/${remittance.property_id}`);
    return { success: true };
  }

  // Decision === 'verify'
  const finalDates =
    coveredDates && coveredDates.length > 0
      ? Array.from(new Set(coveredDates)).sort()
      : (remittance.covered_dates as string[]);
  const finalAmount =
    amount && amount > 0
      ? Number(amount.toFixed(2))
      : Number(remittance.parsed_amount || 0);

  if (remittance.transaction_id && finalDates.length > 0 && finalAmount > 0) {
    const updatedNote = buildRemittanceTransactionNote({
      provider: (remittance.provider as RemittanceProvider) || 'unknown',
      referenceNumber: remittance.reference_number,
      coveredDates: finalDates,
      driverNote: remittance.driver_note,
    });

    await supabase
      .from('bili_transactions')
      .update({
        amount: finalAmount,
        occurred_on: finalDates[0],
        note: updatedNote,
        updated_at: nowIso,
      })
      .eq('id', remittance.transaction_id)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id);
  }

  const { error: verErr } = await supabase
    .from('bili_property_remittances')
    .update({
      verification_status: 'verified',
      verified_at: nowIso,
      parsed_amount: finalAmount,
      covered_dates: finalDates,
      operator_note: operatorNote?.trim() || null,
      updated_at: nowIso,
    })
    .eq('id', remittanceId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (verErr) {
    return { success: false, error: 'Failed to mark remittance verified.' };
  }

  await logAuditEntry({
    userId: user.id,
    action: 'UPDATE',
    entityType: 'property',
    entityId: remittance.property_id,
    oldData: { verification_status: remittance.verification_status },
    newData: { remittanceId, verification_status: 'verified', finalAmount, finalDates },
  });

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/properties');
  revalidatePath(`/dashboard/properties/${remittance.property_id}`);
  return { success: true };
}
