-- Optional one-line note for a single drop (e.g. an extra pickup time), shown under the pickup location
-- when extra_note_enabled is true and the text isn't empty. New and planned drops start with it off.
alter table public.drops add column if not exists extra_note text;
alter table public.drops add column if not exists extra_note_enabled boolean not null default false;
