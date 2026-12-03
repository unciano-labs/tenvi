import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireWebsiteUser } from '@/lib/auth/guards';
import { WEBSITE_ID } from '@/lib/constants';

const uuidSchema = z.string().uuid();

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
]);

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'Invalid account ID' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: account, error: fetchErr } = await supabase
    .from('bili_savings')
    .select('qr_code_path, qr_code_mime')
    .eq('id', parsedId.data)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', auth.user.id)
    .is('deleted_at', null)
    .maybeSingle();

  if (fetchErr || !account?.qr_code_path) {
    return NextResponse.json({ error: 'QR code not found' }, { status: 404 });
  }

  const { data: blob, error: downloadErr } = await supabase.storage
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
      'Cache-Control': 'private, max-age=300',
    },
  });
}
