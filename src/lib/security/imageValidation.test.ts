import { describe, it, expect } from 'vitest';
import {
  detectImageFormatFromBuffer,
  validateUploadedPaymentImage,
  MAX_REMITTANCE_IMAGE_BYTES,
} from './imageValidation';

describe('imageValidation (magic bytes & strict upload security)', () => {
  it('accepts valid JPEG, PNG, WebP, and HEIC binary headers', () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    expect(detectImageFormatFromBuffer(jpg)).toEqual({ mime: 'image/jpeg', ext: 'jpg' });

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    expect(detectImageFormatFromBuffer(png)).toEqual({ mime: 'image/png', ext: 'png' });

    const webp = Buffer.concat([
      Buffer.from('RIFF', 'ascii'),
      Buffer.from([0x24, 0x00, 0x00, 0x00]),
      Buffer.from('WEBP', 'ascii'),
      Buffer.from('VP8 ', 'ascii'),
    ]);
    expect(detectImageFormatFromBuffer(webp)).toEqual({ mime: 'image/webp', ext: 'webp' });

    const heic = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x18]),
      Buffer.from('ftypheic', 'ascii'),
      Buffer.from([0x00, 0x00, 0x00, 0x00]),
    ]);
    expect(detectImageFormatFromBuffer(heic)).toEqual({ mime: 'image/heic', ext: 'heic' });
  });

  it('rejects PDF, SVG, HTML, and spoofed image payloads', () => {
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>', 'utf8');
    expect(validateUploadedPaymentImage(pdf, 'image/jpeg').valid).toBe(false);

    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
    expect(validateUploadedPaymentImage(svg, 'image/svg+xml').valid).toBe(false);

    const html = Buffer.from('<!DOCTYPE html><html><body>xss</body></html>', 'utf8');
    expect(validateUploadedPaymentImage(html, 'image/png').valid).toBe(false);

    const tooBig = Buffer.alloc(MAX_REMITTANCE_IMAGE_BYTES + 1, 0xff);
    tooBig[0] = 0xff;
    tooBig[1] = 0xd8;
    tooBig[2] = 0xff;
    const sizeCheck = validateUploadedPaymentImage(tooBig, 'image/jpeg');
    expect(sizeCheck.valid).toBe(false);
  });

  it('produces stable SHA-256 hashes regardless of filename or metadata claims', () => {
    const pngA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04]);
    const pngB = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04]);
    const resA = validateUploadedPaymentImage(pngA, 'image/png');
    const resB = validateUploadedPaymentImage(pngB, 'image/png');
    expect(resA.valid && resB.valid).toBe(true);
    if (resA.valid && resB.valid) {
      expect(resA.sha256).toBe(resB.sha256);
    }
  });
});
