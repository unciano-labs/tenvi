-- Migration: Driver Boundary Upload Links & Receipt Remittances for Properties/Assets
-- Enables asset-scoped public upload URLs (no PIN, SHA-256 token hash + AES-256-GCM stored copy),
-- GrabPay/GCash Gemini Vision parsing, strict duplicate/reuse prevention, and operator verification queue.

CREATE TABLE IF NOT EXISTS public.bili_property_upload_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES public.websites(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES public.bili_properties(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  encrypted_token text NOT NULL,
  label text,
  is_active boolean NOT NULL DEFAULT true,
  stale_threshold_hours integer NOT NULL DEFAULT 48 CHECK (stale_threshold_hours >= 1 AND stale_threshold_hours <= 720),
  last_used_at timestamptz DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_bili_property_upload_links_property
  ON public.bili_property_upload_links(website_id, user_id, property_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.bili_property_remittances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES public.websites(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES public.bili_properties(id) ON DELETE CASCADE,
  upload_link_id uuid REFERENCES public.bili_property_upload_links(id) ON DELETE SET NULL,
  transaction_id uuid REFERENCES public.bili_transactions(id) ON DELETE SET NULL,
  covered_dates text[] NOT NULL DEFAULT '{}',
  storage_path text NOT NULL,
  file_sha256 text NOT NULL,
  file_mime text NOT NULL,
  file_size integer NOT NULL,
  provider text NOT NULL DEFAULT 'unknown',
  reference_number text,
  parsed_amount numeric(12,2),
  receipt_timestamp timestamptz,
  sender_name text,
  recipient_hint text,
  receipt_status text DEFAULT 'unknown',
  verification_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('pending_verification', 'verified', 'rejected')),
  flag_reasons text[] NOT NULL DEFAULT '{}',
  driver_note text,
  operator_note text,
  ai_raw_json jsonb,
  verified_at timestamptz DEFAULT NULL,
  rejected_at timestamptz DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz DEFAULT NULL
);

-- Lookup by property + status + chronological order
CREATE INDEX IF NOT EXISTS idx_bili_property_remittances_property
  ON public.bili_property_remittances(website_id, user_id, property_id, created_at DESC)
  WHERE deleted_at IS NULL;

-- Strict anti-duplicate index: prevent identical file upload reuse across an operator's assets
CREATE UNIQUE INDEX IF NOT EXISTS uniq_bili_property_remittances_file_hash
  ON public.bili_property_remittances(website_id, user_id, file_sha256)
  WHERE deleted_at IS NULL;

-- Strict anti-reuse index: prevent same GrabPay/GCash Reference No. from being submitted twice
CREATE UNIQUE INDEX IF NOT EXISTS uniq_bili_property_remittances_provider_ref
  ON public.bili_property_remittances(website_id, user_id, lower(provider), upper(reference_number))
  WHERE deleted_at IS NULL AND reference_number IS NOT NULL AND length(reference_number) >= 6;

-- Enable Row Level Security
ALTER TABLE public.bili_property_upload_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bili_property_remittances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bili_property_upload_links_user_isolation" ON public.bili_property_upload_links;
CREATE POLICY "bili_property_upload_links_user_isolation"
  ON public.bili_property_upload_links
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "bili_property_remittances_user_isolation" ON public.bili_property_remittances;
CREATE POLICY "bili_property_remittances_user_isolation"
  ON public.bili_property_remittances
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
