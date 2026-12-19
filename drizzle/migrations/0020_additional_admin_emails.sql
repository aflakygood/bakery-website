-- Allow more Google accounts to sign in to /admin. Add future admins to this list.
-- The role is granted only once the email is confirmed (a verified Google sign-in or a clicked
-- confirmation link), so signing up with someone else's address never yields admin access.
create or replace function public.assign_bakery_owner_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email_confirmed_at is not null and lower(new.email) in (
    'aflakygood@gmail.com',
    'ayushbajaj29@gmail.com',
    'gargshreya01@gmail.com'
  ) then
    insert into public.user_roles (user_id, role)
    values (new.id, 'admin')
    on conflict (user_id, role) do nothing;
  end if;
  return new;
end;
$$;

-- OAuth sign-ins may be marked confirmed by an update after the row is inserted.
drop trigger if exists assign_bakery_owner_role_after_signup on auth.users;
create trigger assign_bakery_owner_role_after_signup
  after insert or update of email_confirmed_at on auth.users
  for each row execute procedure public.assign_bakery_owner_role();

-- Also grant access when the account already exists before this migration runs.
insert into public.user_roles (user_id, role)
select id, 'admin'::public.app_role
from auth.users
where email_confirmed_at is not null
  and lower(email) in (
    'aflakygood@gmail.com',
    'ayushbajaj29@gmail.com',
    'gargshreya01@gmail.com'
  )
on conflict (user_id, role) do nothing;
