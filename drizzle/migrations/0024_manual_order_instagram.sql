-- Manual orders can also come in through Instagram.
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders
  add constraint orders_source_check check (source in ('website', 'whatsapp', 'instagram', 'phone', 'other'));
