-- Migration: Bank & Card QR Code Uploads + Public Shareable Links for bili_savings
-- Stores private QR images in bili-documents storage bucket, with SHA-256 token hash + AES-256-GCM encrypted share token.

ALTER TABLE public.bili_savings
  ADD COLUMN IF NOT EXISTS qr_code_path text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS qr_code_mime text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS qr_share_token_hash text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS qr_encrypted_token text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS qr_share_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS qr_updated_at timestamptz DEFAULT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_bili_savings_qr_share_token_hash
  ON public.bili_savings(qr_share_token_hash)
  WHERE deleted_at IS NULL AND qr_share_token_hash IS NOT NULL;
