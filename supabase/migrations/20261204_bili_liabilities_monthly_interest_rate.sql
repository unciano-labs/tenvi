-- Migration: Allow 'monthly' (reducing-balance monthly interest rate) in bili_liabilities.interest_rate_type

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT c.conname INTO constraint_name
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  WHERE n.nspname = 'public'
    AND t.relname = 'bili_liabilities'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%interest_rate_type%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.bili_liabilities DROP CONSTRAINT %I', constraint_name);
  END IF;

  ALTER TABLE public.bili_liabilities
    ADD CONSTRAINT bili_liabilities_interest_rate_type_check
    CHECK (interest_rate_type IN ('annual', 'monthly', 'monthly_addon'));
END $$;
