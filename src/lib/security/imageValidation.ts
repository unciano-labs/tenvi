/**
 * Strict binary image validation & SHA-256 fingerprinting for Driver Remittance uploads.
 * Inspects true file magic bytes rather than trusting client MIME types or filename extensions.
 */

import crypto from 'node:crypto';

export const MAX_REMITTANCE_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB

export type DetectedImageFormat = {
  mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic';
  ext: 'jpg' | 'png' | 'webp' | 'heic';
};

const HEIF_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'mif1',
  'msf1',
  'heis',
  'hevs',
  'avic',
]);

/**
 * Detect actual image format from binary magic headers.
 * Explicitly returns null for SVG, HTML, PDF, ZIP, scripts, or malformed bytes.
 */
export function detectImageFormatFromBuffer(buf: Buffer): DetectedImageFormat | null {
  if (!buf || buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }

  // WebP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }

  // HEIC / HEIF (ISO Base Media File Format): bytes 4..8 == 'ftyp', brand at 8..12 (or compatible brands)
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const majorBrand = buf.toString('ascii', 8, 12).toLowerCase();
    if (HEIF_BRANDS.has(majorBrand)) {
      return { mime: 'image/heic', ext: 'heic' };
    }
    const maxScan = Math.min(buf.length, 64);
    for (let offset = 16; offset + 4 <= maxScan; offset += 4) {
      const compatBrand = buf.toString('ascii', offset, offset + 4).toLowerCase();
      if (HEIF_BRANDS.has(compatBrand)) {
        return { mime: 'image/heic', ext: 'heic' };
      }
    }
  }

  return null;
}

export function computeImageSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function validateUploadedPaymentImage(
  buf: Buffer,
  declaredMime?: string | null
):
  | {
      valid: true;
      mime: DetectedImageFormat['mime'];
      ext: DetectedImageFormat['ext'];
      sha256: string;
      size: number;
    }
  | {
      valid: false;
      error: string;
    } {
  if (!buf || buf.length === 0) {
    return { valid: false, error: 'Please upload a valid payment screenshot image.' };
  }

  if (buf.length > MAX_REMITTANCE_IMAGE_BYTES) {
    return {
      valid: false,
      error: 'Screenshot file is too large. Maximum allowed size is 8 MB.',
    };
  }

  // Reject SVG declared MIME explicitly even before magic-byte inspection
  if (declaredMime && declaredMime.toLowerCase().includes('svg')) {
    return {
      valid: false,
      error: 'SVG files are not allowed. Please upload a JPG, PNG, WebP, or HEIC screenshot.',
    };
  }

  const detected = detectImageFormatFromBuffer(buf);
  if (!detected) {
    return {
      valid: false,
      error: 'Only valid payment screenshot images (JPG, PNG, WebP, or HEIC) are allowed.',
    };
  }

  return {
    valid: true,
    mime: detected.mime,
    ext: detected.ext,
    sha256: computeImageSha256(buf),
    size: buf.length,
  };
}
