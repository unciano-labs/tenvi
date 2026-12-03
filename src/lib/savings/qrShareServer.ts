/**
 * Server-only helpers for Savings / Bank QR codes:
 * - Token hashing (SHA-256) and encrypted storage (AES-256-GCM)
 * - Magic-byte image validation (blocks SVG, HTML, scripts, PDFs)
 * - Safe DTO mapping (strips token hashes & encrypted tokens before passing to Client Components)
 */

import crypto from 'node:crypto';
import { encryptAccessToken, decryptAccessToken } from '@/lib/security/tokenVault';
import {
  detectImageFormatFromBuffer,
  computeImageSha256,
  type DetectedImageFormat,
} from '@/lib/security/imageValidation';
import { buildSavingsQrImageUrl, MAX_SAVINGS_QR_BYTES } from '@/lib/savings/qrShare';
import type { SavingsAccount } from '@/types';

export function hashQrShareToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function generateQrShareTokenPair(): {
  rawToken: string;
  tokenHash: string;
  encryptedToken: string;
} {
  const rawToken = crypto.randomBytes(24).toString('base64url');
  return {
    rawToken,
    tokenHash: hashQrShareToken(rawToken),
    encryptedToken: encryptAccessToken(rawToken),
  };
}

export function buildQrSharePathFromEncryptedToken(
  encryptedToken?: string | null
): string | null {
  if (!encryptedToken) return null;
  try {
    const raw = decryptAccessToken(encryptedToken);
    if (!raw) return null;
    return `/qr/${raw}`;
  } catch {
    return null;
  }
}

export function validateUploadedQrImage(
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
    return { valid: false, error: 'Please upload a valid QR code image.' };
  }

  if (buf.length > MAX_SAVINGS_QR_BYTES) {
    return {
      valid: false,
      error: 'QR code image is too large. Maximum allowed size is 8 MB.',
    };
  }

  if (declaredMime && declaredMime.toLowerCase().includes('svg')) {
    return {
      valid: false,
      error: 'SVG files are not allowed. Please upload a PNG, JPG, WebP, or HEIC image.',
    };
  }

  const detected = detectImageFormatFromBuffer(buf);
  if (!detected) {
    return {
      valid: false,
      error: 'Only valid image files (PNG, JPG, WebP, or HEIC) are allowed for QR codes.',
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

export function mapSavingsAccountForClient(
  raw: Record<string, any>
): SavingsAccount {
  const {
    qr_share_token_hash: _hash,
    qr_encrypted_token: encryptedToken,
    ...rest
  } = raw;

  const hasQr = Boolean(raw.qr_code_path);
  const qrImageUrl = hasQr
    ? buildSavingsQrImageUrl(raw.id, raw.qr_updated_at || raw.updated_at)
    : null;
  const qrSharePath = hasQr
    ? buildQrSharePathFromEncryptedToken(encryptedToken)
    : null;

  return {
    ...(rest as SavingsAccount),
    color: raw.color || raw.color_theme,
    qr_share_enabled: raw.qr_share_enabled ?? true,
    qr_image_url: qrImageUrl,
    qr_share_path: qrSharePath,
  };
}
