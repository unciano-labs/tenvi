import { describe, it, expect } from 'vitest';
import {
  buildSavingsQrImageUrl,
  buildPublicQrImageUrl,
  sanitizeQrDownloadFilename,
  getExtensionFromMime,
} from './qrShare';
import {
  generateQrShareTokenPair,
  hashQrShareToken,
  buildQrSharePathFromEncryptedToken,
  validateUploadedQrImage,
  mapSavingsAccountForClient,
} from './qrShareServer';

describe('qrShare client helpers', () => {
  it('builds cache-busted image URLs for owner and public endpoints', () => {
    expect(buildSavingsQrImageUrl('acc-1')).toBe('/api/savings/acc-1/qr');
    expect(buildSavingsQrImageUrl('acc-1', '2026-12-04T00:00:00Z')).toBe(
      '/api/savings/acc-1/qr?v=2026-12-04T00%3A00%3A00Z'
    );
    expect(buildPublicQrImageUrl('tok123', '2026-12-04')).toBe(
      '/api/qr/tok123/image?v=2026-12-04'
    );
  });

  it('sanitizes download filenames with proper extension', () => {
    expect(
      sanitizeQrDownloadFilename('BPI (Bank of the Philippine Islands)', 'Emergency Fund', 'image/png')
    ).toBe('BPI-Bank-of-the-Philippine-Islands-Emergency-Fund-QR.png');
    expect(sanitizeQrDownloadFilename('GCash', 'Main', 'image/jpeg')).toBe('GCash-Main-QR.jpg');
    expect(getExtensionFromMime('image/webp')).toBe('webp');
  });
});

describe('qrShareServer helpers', () => {
  it('generates verifiable token pair and decrypts back to share path', () => {
    const pair = generateQrShareTokenPair();
    expect(pair.rawToken.length).toBeGreaterThanOrEqual(24);
    expect(pair.tokenHash).toBe(hashQrShareToken(pair.rawToken));
    expect(buildQrSharePathFromEncryptedToken(pair.encryptedToken)).toBe(
      `/qr/${pair.rawToken}`
    );
  });

  it('validates PNG magic bytes and rejects SVG/malformed buffers', () => {
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const resValid = validateUploadedQrImage(validPng, 'image/png');
    expect(resValid.valid).toBe(true);
    if (resValid.valid) {
      expect(resValid.mime).toBe('image/png');
      expect(resValid.ext).toBe('png');
    }

    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const resSvg = validateUploadedQrImage(svgBuf, 'image/svg+xml');
    expect(resSvg.valid).toBe(false);

    const textBuf = Buffer.from('not an image at all');
    const resText = validateUploadedQrImage(textBuf, 'image/png');
    expect(resText.valid).toBe(false);
  });

  it('strips sensitive token fields when mapping account for client', () => {
    const pair = generateQrShareTokenPair();
    const mapped = mapSavingsAccountForClient({
      id: '11111111-1111-1111-1111-111111111111',
      website_id: 'w1',
      user_id: 'u1',
      name: 'Emergency Fund',
      account_type: 'digital_bank',
      institution_name: 'Maya Savings',
      current_balance: 50000,
      color_theme: 'emerald',
      is_active: true,
      qr_code_path: 'u1/savings-qr/111/qr.png',
      qr_code_mime: 'image/png',
      qr_share_token_hash: pair.tokenHash,
      qr_encrypted_token: pair.encryptedToken,
      qr_share_enabled: true,
      qr_updated_at: '2026-12-04T00:00:00Z',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-04T00:00:00Z',
    });

    expect('qr_share_token_hash' in mapped).toBe(false);
    expect('qr_encrypted_token' in mapped).toBe(false);
    expect(mapped.qr_image_url).toBe(
      '/api/savings/11111111-1111-1111-1111-111111111111/qr?v=2026-12-04T00%3A00%3A00Z'
    );
    expect(mapped.qr_share_path).toBe(`/qr/${pair.rawToken}`);
  });
});
