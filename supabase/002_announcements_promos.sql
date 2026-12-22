-- ZVX You Birthday — 002: pengumuman, promo publik, announcement otomatis
-- Jalankan SETELAH schema.sql. Aman dijalankan ulang.

-- ---------------------------------------------------------------------------
-- Promo: tandai promo yang boleh tampil ke publik
-- ---------------------------------------------------------------------------
alter table public.promo_codes
  add column if not exists is_public boolean not null default true;

-- ---------------------------------------------------------------------------
-- Pengumuman (dibaca publik, ditulis admin atau trigger sistem)
-- ---------------------------------------------------------------------------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'admin' check (kind in ('admin','promo')),
  source text not null default 'admin' check (source in ('admin','system')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  body text check (body is null or char_length(body) <= 300),
  promo_code text check (promo_code is null or promo_code ~ '^[A-Z0-9_-]{3,32}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz
);

create index if not exists announcements_created_idx on public.announcements (created_at desc);

alter table public.announcements enable row level security;
alter table public.announcements force row level security;

drop policy if exists "Public read live announcements" on public.announcements;
drop policy if exists "Admins manage announcements" on public.announcements;

create policy "Public read live announcements"
on public.announcements for select to anon, authenticated
using (expires_at is null or expires_at > now());

create policy "Admins manage announcements"
on public.announcements for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to anon;
grant select, insert, update, delete on public.announcements to authenticated;

-- ---------------------------------------------------------------------------
-- Kode promo baru → announcement sistem otomatis
-- ---------------------------------------------------------------------------
create or replace function public.announce_new_promo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_discount text;
  v_body text;
begin
  if not (new.active and new.is_public) then
    return new;
  end if;

  v_discount := case new.discount_type
    when 'percent' then 'Diskon ' || new.discount_value || '%'
    else 'Potongan Rp' || replace(to_char(new.discount_value, 'FM999,999,999'), ',', '.')
  end;

  v_body := v_discount || ' dengan kode ' || new.code || '.';
  if new.valid_until is not null then
    v_body := v_body || ' Berlaku sampai ' || to_char(new.valid_until at time zone 'Asia/Jakarta', 'DD-MM-YYYY') || '.';
  end if;
  if new.description is not null and btrim(new.description) <> '' then
    v_body := left(v_body || ' ' || btrim(new.description), 300);
  end if;

  insert into public.announcements (kind, source, title, body, promo_code, expires_at)
  values ('promo', 'system', 'Kode promo baru sudah hadir', v_body, new.code, new.valid_until);

  return new;
end;
$$;

drop trigger if exists promo_codes_announce on public.promo_codes;
create trigger promo_codes_announce
after insert on public.promo_codes
for each row execute function public.announce_new_promo();

-- ---------------------------------------------------------------------------
-- Daftar promo publik untuk halaman Promo (hanya kolom aman)
-- ---------------------------------------------------------------------------
drop function if exists public.public_promos();
create or replace function public.public_promos()
returns table (code text, description text, discount_type text, discount_value integer, valid_until timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.code, p.description, p.discount_type, p.discount_value, p.valid_until
    from public.promo_codes p
   where p.active
     and p.is_public
     and (p.valid_from  is null or p.valid_from  <= now())
     and (p.valid_until is null or p.valid_until >  now())
     and (p.max_redemptions is null or p.redemption_count < p.max_redemptions)
   order by p.created_at desc
   limit 20;
$$;

revoke execute on function public.public_promos()      from public, anon, authenticated;
revoke execute on function public.announce_new_promo() from public, anon, authenticated;
grant  execute on function public.public_promos()      to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: pengumuman muncul langsung di browser pengunjung
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'announcements'
  ) then
    alter publication supabase_realtime add table public.announcements;
  end if;
end;
$$;
