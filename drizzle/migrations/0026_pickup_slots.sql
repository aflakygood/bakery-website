-- Pickup time choices for one drop: a JSON array of labels, e.g. ["Friday Dec 25th 10am - 12pm pickup", ...].
-- Empty (the default) means customers don't choose; the first label is the pre-selected option.
-- New and planned drops start with none, since the times belong to that drop's dates.
alter table public.drops add column if not exists pickup_options jsonb not null default '[]'::jsonb;
alter table public.drops drop constraint if exists drops_pickup_options_check;
alter table public.drops add constraint drops_pickup_options_check check (jsonb_typeof(pickup_options) = 'array');

-- The option the customer picked, copied as text so the order still reads right if the labels change later.
-- Null for orders placed before this existed or for drops without options.
alter table public.orders add column if not exists pickup_slot text;
