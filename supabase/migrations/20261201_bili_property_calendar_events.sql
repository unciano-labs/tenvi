-- Migration: Add bili_property_calendar_events for Coding Dates and Maintenance Dates on Assets/Properties
-- Supports single-date and multi-date schedule entries with optional notes, tenant isolation, and soft deletes.

CREATE TABLE IF NOT EXISTS public.bili_property_calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES public.websites(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES public.bili_properties(id) ON DELETE CASCADE,
  event_date date NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('coding', 'maintenance')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_bili_property_calendar_events_lookup
  ON public.bili_property_calendar_events(website_id, user_id, property_id, event_date)
  WHERE deleted_at IS NULL;

ALTER TABLE public.bili_property_calendar_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bili_property_calendar_events_user_isolation" ON public.bili_property_calendar_events;
CREATE POLICY "bili_property_calendar_events_user_isolation"
  ON public.bili_property_calendar_events
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
