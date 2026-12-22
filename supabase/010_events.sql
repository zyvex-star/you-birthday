-- 010: Event yang diatur dari panel admin (tab Event). Jalankan setelah 001-009. Aman diulang.
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 80),
  description text check (char_length(description) <= 300),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  promo_code text check (promo_code is null or promo_code ~ '^[A-Za-z0-9_-]{3,40}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;
grant select, insert, update, delete on public.events to authenticated;
drop policy if exists "admin events manage" on public.events;
create policy "admin events manage" on public.events for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.public_events()
returns table (id uuid, title text, description text, starts_at timestamptz, ends_at timestamptz, promo_code text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.title, e.description, e.starts_at, e.ends_at, e.promo_code
    from public.events e
   where e.active and e.starts_at <= now() and e.ends_at > now()
   order by e.ends_at limit 10 $$;
revoke execute on function public.public_events() from public, anon, authenticated;
grant execute on function public.public_events() to anon, authenticated;
