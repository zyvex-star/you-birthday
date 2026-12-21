-- ZVX You Birthday — 004: kotak saran dari pengunjung
-- Jalankan setelah schema.sql. Aman dijalankan ulang.

create table if not exists public.suggestions (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'saran' check (kind in ('saran','kendala','ide')),
  name text check (name is null or char_length(btrim(name)) between 1 and 60),
  contact text check (contact is null or char_length(btrim(contact)) between 3 and 120),
  message text not null check (char_length(btrim(message)) between 10 and 600),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists suggestions_created_idx on public.suggestions (is_read, created_at desc);

alter table public.suggestions enable row level security;
alter table public.suggestions force row level security;

drop policy if exists "Anyone can send suggestions" on public.suggestions;
drop policy if exists "Admins manage suggestions" on public.suggestions;

-- Pengunjung hanya boleh MENGIRIM. Tidak ada policy select untuk mereka.
create policy "Anyone can send suggestions"
on public.suggestions for insert to anon, authenticated
with check (is_read = false);

create policy "Admins manage suggestions"
on public.suggestions for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

-- Hak akses per kolom: pengunjung tidak bisa mengisi id, is_read, atau created_at.
revoke all on public.suggestions from anon, authenticated;
grant insert (kind, name, contact, message) on public.suggestions to anon, authenticated;
grant select, update, delete on public.suggestions to authenticated;

-- Pembatas banjir: maksimal 20 saran per menit untuk seluruh situs.
create or replace function public.suggestions_throttle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.suggestions where created_at > now() - interval '1 minute') >= 20 then
    raise exception 'terlalu banyak saran, coba lagi sebentar' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.suggestions_throttle() from public, anon, authenticated;

drop trigger if exists suggestions_throttle on public.suggestions;
create trigger suggestions_throttle
before insert on public.suggestions
for each row execute function public.suggestions_throttle();
