import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { WEBSITE_ID } from '@/lib/constants';
import { checkRateLimit, getClientIp } from '@/lib/security/rateLimit';
import { hashQrShareToken } from '@/lib/savings/qrShareServer';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
]);

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!token || token.trim().length < 16) {
    return NextResponse.json({ error: 'QR link not found' }, { status: 404 });
  }

  const ip = await getClientIp();
  const limit = await checkRateLimit(`qr_public_img:${ip}`, 60, 60);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please try again shortly.' },
      { status: 429 }
    );
  }

  const tokenHash = hashQrShareToken(token);
  const admin = createAdminClient();

  const { data: account, error: fetchErr } = await admin
    .from('bili_savings')
    .select('qr_code_path, qr_code_mime, qr_share_enabled, is_active, deleted_at')
    .eq('website_id', WEBSITE_ID)
    .eq('qr_share_token_hash', tokenHash)
    .is('deleted_at', null)
    .maybeSingle();

  if (
    fetchErr ||
    !account ||
    !account.is_active ||
    account.qr_share_enabled === false ||
    !account.qr_code_path
  ) {
    return NextResponse.json({ error: 'QR code unavailable' }, { status: 404 });
  }

  const { data: blob, error: downloadErr } = await admin.storage
    .from('bili-documents')
    .download(account.qr_code_path);

  if (downloadErr || !blob) {
    return NextResponse.json({ error: 'Unable to load QR image' }, { status: 404 });
  }

  const buffer = await blob.arrayBuffer();
  const safeMime =
    account.qr_code_mime && ALLOWED_IMAGE_MIMES.has(account.qr_code_mime)
      ? account.qr_code_mime
      : 'image/png';

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': safeMime,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
