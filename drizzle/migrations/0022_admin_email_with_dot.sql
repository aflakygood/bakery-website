-- Shreya's Google account is garg.shreya01@gmail.com. Gmail ignores the dot, but the allow-list
-- compares exact strings, so list the address Google actually returns.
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
    'gargshreya01@gmail.com',
    'garg.shreya01@gmail.com'
  ) then
    insert into public.user_roles (user_id, role)
    values (new.id, 'admin')
    on conflict (user_id, role) do nothing;
  end if;
  return new;
end;
$$;

insert into public.user_roles (user_id, role)
select id, 'admin'::public.app_role
from auth.users
where email_confirmed_at is not null
  and lower(email) in (
    'aflakygood@gmail.com',
    'ayushbajaj29@gmail.com',
    'gargshreya01@gmail.com',
    'garg.shreya01@gmail.com'
  )
on conflict (user_id, role) do nothing;
