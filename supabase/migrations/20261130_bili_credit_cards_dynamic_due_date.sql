-- Migration: Add dynamic billing due date configuration and weekend banking-day shifting to bili_credit_cards
-- Supports both 'days_after_statement' (N days after statement cutoff) and legacy 'fixed_day' schedules.

ALTER TABLE public.bili_credit_cards
  ADD COLUMN IF NOT EXISTS due_date_mode text NOT NULL DEFAULT 'fixed_day'
    CHECK (due_date_mode IN ('fixed_day', 'days_after_statement')),
  ADD COLUMN IF NOT EXISTS payment_due_days integer NULL
    CHECK (payment_due_days IS NULL OR (payment_due_days BETWEEN 1 AND 60)),
  ADD COLUMN IF NOT EXISTS shift_weekend_due_date boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.bili_credit_cards.due_date_mode IS 'Determines due date calculation: fixed_day (calendar due_day) or days_after_statement (statement_day + payment_due_days)';
COMMENT ON COLUMN public.bili_credit_cards.payment_due_days IS 'Number of calendar days after statement cutoff before payment is due (used when due_date_mode = days_after_statement)';
COMMENT ON COLUMN public.bili_credit_cards.shift_weekend_due_date IS 'When true, due dates landing on Saturday (+2d) or Sunday (+1d) move to the next banking day (Monday)';
