-- ZVX You Birthday — Supabase schema (hardened)
-- Jalankan di Supabase SQL Editor pada project baru. Policy dan fungsi aman dijalankan ulang;
-- tabel yang SUDAH ada tidak ikut berubah (CREATE TABLE IF NOT EXISTS), lihat supabase/README.md.
--
-- Model keamanan:
--   1. Tidak ada akses anon sama sekali ke tabel maupun fungsi.
--   2. RLS aktif dan DIPAKSA (force) di semua tabel.
--   3. Hak akses tabel dicabut lalu diberikan ulang seminimal mungkin (least privilege).
--   4. Admin hanya lewat app_metadata.role = 'admin' (tidak bisa diedit user) dan sesi MFA (aal2).
--   5. Semua fungsi memakai search_path kosong, sehingga tidak bisa dibajak lewat schema palsu.
--   6. Fungsi yang menyentuh data pelanggan hanya bisa dipanggil service_role (Edge Function).
--   7. Riwayat status (order_events) bersifat append-only: tidak bisa diubah atau dihapus.

-- ---------------------------------------------------------------------------
-- Tabel
-- ---------------------------------------------------------------------------

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  -- Kode acak (bukan urutan) supaya nomor pesanan orang lain tidak bisa ditebak.
  order_code text not null unique
    default ('ZVX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)))
    check (order_code ~ '^ZVX-[A-Z0-9]{8,16}$'),
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 80),
  customer_contact text not null check (char_length(btrim(customer_contact)) between 3 and 120),
  service_type text not null
    check (service_type in ('birthday-website','friendship-website','digital-gift','other')),
  package_name text check (package_name is null or char_length(package_name) <= 60),
  order_notes text check (order_notes is null or char_length(order_notes) <= 2000),
  promo_code text check (promo_code is null or promo_code ~ '^[A-Z0-9_-]{3,32}$'),
  total_amount integer check (total_amount is null or total_amount between 0 and 100000000),
  status text not null default 'pending'
    check (status in ('pending','confirmed','in_progress','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,32}$'),
  description text check (description is null or char_length(description) <= 200),
  discount_type text not null check (discount_type in ('fixed','percent')),
  discount_value integer not null check (discount_value > 0),
  active boolean not null default true,
  valid_from timestamptz,
  valid_until timestamptz,
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  redemption_count integer not null default 0 check (redemption_count >= 0),
  created_at timestamptz not null default now(),
  constraint promo_percent_range check (discount_type <> 'percent' or discount_value <= 100),
  constraint promo_valid_window check (valid_until is null or valid_from is null or valid_until > valid_from),
  constraint promo_redemption_cap check (max_redemptions is null or redemption_count <= max_redemptions)
);

create table if not exists public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists order_events_order_id_idx on public.order_events (order_id, created_at desc);
create index if not exists orders_status_created_idx on public.orders (status, created_at desc);

-- ---------------------------------------------------------------------------
-- Fungsi dan trigger (semua: search_path kosong, nama objek selalu lengkap)
-- ---------------------------------------------------------------------------

-- Cek admin: peran dari app_metadata (hanya server yang bisa menulis) + sesi MFA.
create or replace function public.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
     and coalesce((select auth.jwt() ->> 'aal') = 'aal2', false);
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
before update on public.orders
for each row execute function public.set_updated_at();

-- Identitas pesanan tidak boleh diubah setelah dibuat.
create or replace function public.orders_lock_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.order_code <> old.order_code or new.created_at <> old.created_at then
    raise exception 'order identity columns are immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_lock_identity on public.orders;
create trigger orders_lock_identity
before update on public.orders
for each row execute function public.orders_lock_identity();

-- Catat setiap perubahan status secara otomatis (tidak bergantung pada kode klien).
create or replace function public.orders_log_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.order_events (order_id, status) values (new.id, new.status);
  end if;
  return new;
end;
$$;

drop trigger if exists orders_log_status on public.orders;
create trigger orders_log_status
after insert or update of status on public.orders
for each row execute function public.orders_log_status();

-- order_events: append-only.
create or replace function public.order_events_block_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Penghapusan lewat cascade saat pesanan dihapus tetap diizinkan.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'order_events is append-only';
end;
$$;

drop trigger if exists order_events_no_update on public.order_events;
create trigger order_events_no_update
before update or delete on public.order_events
for each row execute function public.order_events_block_changes();

-- Pemakaian promo yang atomik (mencegah dua permintaan bersamaan melewati batas kuota).
create or replace function public.redeem_promo(p_code text)
returns table (discount_type text, discount_value integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(p_code));
begin
  if v_code !~ '^[A-Z0-9_-]{3,32}$' then
    return;
  end if;

  return query
  update public.promo_codes p
     set redemption_count = p.redemption_count + 1
   where p.code = v_code
     and p.active
     and (p.valid_from  is null or p.valid_from  <= now())
     and (p.valid_until is null or p.valid_until >  now())
     and (p.max_redemptions is null or p.redemption_count < p.max_redemptions)
  returning p.discount_type, p.discount_value;
end;
$$;

-- Pencarian pesanan untuk pelanggan: wajib kode pesanan DAN kontak yang cocok,
-- dan hanya mengembalikan kolom minimum. Dipanggil dari Edge Function (ada rate limit).
create or replace function public.lookup_order_public(p_code text, p_contact text)
returns table (order_code text, service_type text, package_name text, status text, created_at timestamptz, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.order_code, o.service_type, o.package_name, o.status, o.created_at, o.updated_at
    from public.orders o
   where o.order_code = upper(btrim(p_code))
     and lower(btrim(o.customer_contact)) = lower(btrim(p_contact))
   limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.orders       enable row level security;
alter table public.promo_codes  enable row level security;
alter table public.order_events enable row level security;

-- Pemilik tabel pun tunduk pada RLS.
alter table public.orders       force row level security;
alter table public.promo_codes  force row level security;
alter table public.order_events force row level security;

drop policy if exists "Admins can manage orders" on public.orders;
drop policy if exists "Admins can manage promo codes" on public.promo_codes;
drop policy if exists "Admins can manage order events" on public.order_events;
drop policy if exists "Admins manage orders" on public.orders;
drop policy if exists "Admins manage promo codes" on public.promo_codes;
drop policy if exists "Admins read order events" on public.order_events;

create policy "Admins manage orders"
on public.orders for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy "Admins manage promo codes"
on public.promo_codes for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

-- Riwayat hanya bisa dibaca admin. Penulisan dilakukan trigger, bukan klien.
create policy "Admins read order events"
on public.order_events for select to authenticated
using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Hak akses (least privilege)
-- ---------------------------------------------------------------------------

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- Tabel baru di masa depan tidak otomatis terbuka.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Admin (login) hanya diberi hak yang dibutuhkan; RLS tetap menjadi penjaga utama.
grant select, insert, update, delete on public.orders      to authenticated;
grant select, insert, update, delete on public.promo_codes to authenticated;
grant select                         on public.order_events to authenticated;
grant execute on function public.is_admin() to authenticated;

-- Fungsi yang menyentuh data pelanggan: khusus service_role (Edge Function).
grant execute on function public.redeem_promo(text)               to service_role;
grant execute on function public.lookup_order_public(text, text)  to service_role;
