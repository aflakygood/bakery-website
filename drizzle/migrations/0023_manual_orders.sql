-- Orders the owner types in by hand (WhatsApp / phone call). Website orders keep source = 'website'.
alter table public.orders
  add column if not exists source text not null default 'website';
alter table public.orders
  add constraint orders_source_check check (source in ('website', 'whatsapp', 'phone', 'other'));

-- How a manual order was paid (set when it is entered as paid or later marked paid). Website orders leave it empty.
alter table public.orders
  add column if not exists payment_method text;
alter table public.orders
  add constraint orders_payment_method_check check (payment_method in ('zelle', 'cash', 'card'));

-- Manual orders can be recorded before they are paid (status 'unpaid'). They still use up stock.
create or replace function public.item_remaining(_item_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(g.total_qty, i.total_qty) - coalesce((
    select sum((e->>'qty')::int) from public.orders o, jsonb_array_elements(o.items) e
    where o.drop_id = i.drop_id
      and (o.status in ('paid', 'picked_up', 'unpaid') or (o.status = 'pending' and o.created_at > now() - interval '15 minutes'))
      and e->>'item_id' in (
        select s.id::text from public.drop_items s
        where s.id = i.id or (i.group_id is not null and s.group_id = i.group_id)
      )
  ), 0)::int
  from public.drop_items i left join public.item_groups g on g.id = i.group_id
  where i.id = _item_id
$$;
