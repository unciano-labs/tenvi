import { describe, it, expect } from 'vitest';
import {
  buildSavingsQrImageUrl,
  buildPublicQrImageUrl,
  sanitizeQrDownloadFilename,
  getExtensionFromMime,
} from './qrShare';
import {
  clampZoom,
  clampNormalizedPan,
  computeCropDrawRect,
} from './qrCrop';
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

describe('qrCrop math helpers', () => {
  it('centers portrait screenshot cleanly at 1x zoom and scales symmetrically on export', () => {
    const previewRect = computeCropDrawRect({
      naturalWidth: 1080,
      naturalHeight: 2160,
      targetSize: 280,
      zoom: 1,
      panX: 0,
      panY: 0,
    });
    expect(previewRect.dw).toBe(140);
    expect(previewRect.dh).toBe(280);
    expect(previewRect.dx).toBe(70);
    expect(previewRect.dy).toBe(0);

    const exportRect = computeCropDrawRect({
      naturalWidth: 1080,
      naturalHeight: 2160,
      targetSize: 1024,
      zoom: 2,
      panX: 0.1,
      panY: -0.25,
    });
    expect(exportRect.dw).toBe(1024);
    expect(exportRect.dh).toBe(2048);
    expect(exportRect.dx).toBeCloseTo(0.1 * 1024, 5);
    expect(exportRect.dy).toBeCloseTo((1024 - 2048) / 2 - 0.25 * 1024, 5);
  });

  it('clamps zoom and normalized pan within safe bounds', () => {
    expect(clampZoom(0.2)).toBe(1);
    expect(clampZoom(9)).toBe(5);

    const clamped = clampNormalizedPan({
      naturalWidth: 1000,
      naturalHeight: 1000,
      zoom: 1,
      panX: 5,
      panY: -5,
    });
    expect(clamped.panX).toBeCloseTo(0.325, 5);
    expect(clamped.panY).toBeCloseTo(-0.325, 5);
  });
});
