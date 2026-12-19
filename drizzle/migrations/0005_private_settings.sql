-- Server-only settings (e.g. the full pickup address). RLS is on with no policies and
-- anon/authenticated have no grants, so only edge functions (service_role) can read it.
-- The address is revealed to a customer only by confirm-order after a verified payment.
CREATE TABLE IF NOT EXISTS public.private_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.private_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_settings FROM anon, authenticated;
GRANT ALL ON public.private_settings TO service_role;

-- Set the pickup_address row from the Supabase SQL editor, never in a committed migration.
