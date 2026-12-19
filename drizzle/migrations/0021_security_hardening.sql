-- has_role is only needed by signed-in users (RLS policies and admin RPCs are all
-- `to authenticated`), so stop anonymous callers from probing which user ids are admins.
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

-- The 99% code was committed to the public repository. Create a new private code from the
-- Supabase dashboard if one is still needed for testing payments.
update public.discount_codes set active = false where code = 'nintynine';
