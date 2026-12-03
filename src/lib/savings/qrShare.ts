/**
 * Client-safe helpers for Savings / Bank QR codes (URLs, MIME extensions, filenames).
 */

export const MAX_SAVINGS_QR_BYTES = 8 * 1024 * 1024; // 8 MB

export function buildSavingsQrImageUrl(
  accountId: string,
  updatedAt?: string | null
): string {
  const base = `/api/savings/${encodeURIComponent(accountId)}/qr`;
  if (!updatedAt) return base;
  return `${base}?v=${encodeURIComponent(updatedAt)}`;
}

export function buildPublicQrImageUrl(
  token: string,
  updatedAt?: string | null
): string {
  const base = `/api/qr/${encodeURIComponent(token)}/image`;
  if (!updatedAt) return base;
  return `${base}?v=${encodeURIComponent(updatedAt)}`;
}

export function getExtensionFromMime(mime?: string | null): string {
  switch ((mime || '').toLowerCase()) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/heic':
      return 'heic';
    case 'image/png':
    default:
      return 'png';
  }
}

export function sanitizeQrDownloadFilename(
  institutionName: string,
  accountName: string,
  mime?: string | null
): string {
  const rawBase = [institutionName, accountName]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join('-')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);

  const base = rawBase || 'tenvi-account';
  const ext = getExtensionFromMime(mime);
  return `${base}-QR.${ext}`;
}
