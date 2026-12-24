-- UPDATE_ALL.sql: tempel SEMUA isi file ini ke Supabase SQL Editor lalu Run. Aman dijalankan berulang.
-- Isi: 005, 006, 007, 008, 010, 011, 012 (urutan wajib). TIDAK termasuk 001-004 dan 009.

-- ===== 005_orders_live.sql =====
-- 005: pesanan online, cek pesanan, kuota promo. Jalankan setelah 001-004. Aman diulang.
-- Jika schema.sql dijalankan ulang, jalankan file ini lagi (schema.sql mencabut hak fungsi).
alter table public.orders add column if not exists public_note text check (char_length(public_note) <= 300);
alter table public.orders add column if not exists promo_counted boolean not null default false;

alter table public.orders add column if not exists consent_at timestamptz;

create table if not exists public.rate_hits (bucket text not null, at timestamptz not null default now());
alter table public.rate_hits enable row level security;
revoke all on public.rate_hits from anon, authenticated;

create or replace function public.norm_phone(p text) returns text language sql immutable set search_path = '' as $$
  select case when d like '0%' then '62' || substr(d,2) when d like '8%' then '62' || d else d end
  from (select regexp_replace(coalesce(p,''), '\D', '', 'g') d) x $$;

-- Batas per IP dan global per 10 menit. Pemanggil tidak boleh raise setelahnya.
create or replace function public.rate_ok(p_name text, p_ip int, p_all int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare h json := nullif(current_setting('request.headers', true), '')::json;
  k text := p_name || ':' || coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), '?');
begin
  perform pg_advisory_xact_lock(hashtext('rate:' || p_name));
  delete from public.rate_hits where at < now() - interval '10 minutes';
  if (select count(*) from public.rate_hits where bucket = k) >= p_ip
     or (select count(*) from public.rate_hits where bucket like p_name || ':%') >= p_all then return false; end if;
  insert into public.rate_hits (bucket) values (k);
  return true;
end $$;

drop function if exists public.create_order(text,text,text,text,text,text);
create or replace function public.create_order(p_buyer text, p_contact text, p_recipient text, p_service text, p_details text, p_promo text default null, p_package text default null, p_consent boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_phone text := public.norm_phone(p_contact); v_promo text := nullif(upper(btrim(coalesce(p_promo,''))), ''); v_code text;
begin
  if not public.rate_ok('order', 5, 40) then return '{"ok":false,"error":"Terlalu banyak pesanan. Coba lagi 10 menit lagi."}'; end if;
  if coalesce(char_length(btrim(p_buyer)),0) not between 1 and 60 or coalesce(char_length(btrim(p_recipient)),0) not between 1 and 60
     or coalesce(char_length(btrim(p_details)),0) not between 1 and 500
     or coalesce(p_package,'') not in ('basic','interactive','custom')
     or coalesce(p_service,'') not in ('birthday-website','friendship-website','digital-gift','other') then
    return '{"ok":false,"error":"Lengkapi formulir dulu."}'; end if;
  if p_consent is not true then return '{"ok":false,"error":"Setujui Syarat dan Kebijakan Privasi dulu."}'; end if;
  if char_length(v_phone) not between 10 and 15 then return '{"ok":false,"error":"Nomor WhatsApp tidak valid."}'; end if;
  if v_promo is not null and not exists (select 1 from public.promo_codes p where p.code = v_promo and p.active
      and (p.valid_from is null or p.valid_from <= now()) and (p.valid_until is null or p.valid_until > now())
      and (p.max_redemptions is null or p.redemption_count < p.max_redemptions)) then
    return '{"ok":false,"error":"Kode promo tidak berlaku atau sudah habis."}'; end if;
  insert into public.orders (customer_name, customer_contact, service_type, package_name, consent_at, order_notes, promo_code)
  values (btrim(p_buyer), v_phone, p_service, p_package, now(), 'Untuk: ' || btrim(p_recipient) || E'\n' || btrim(p_details), v_promo)
  returning order_code into v_code;
  return jsonb_build_object('ok', true, 'order_code', v_code);
end $$;

create or replace function public.lookup_order(p_code text, p_contact text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  if not public.rate_ok('lookup', 10, 200) then return '{"ok":false,"error":"Terlalu banyak percobaan. Coba lagi 10 menit lagi."}'; end if;
  select * into o from public.orders where order_code = upper(btrim(p_code))
    and public.norm_phone(customer_contact) = public.norm_phone(p_contact) and public.norm_phone(p_contact) <> '';
  if o.id is null then return '{"ok":false,"error":"Pesanan tidak ditemukan. Periksa nomor pesanan dan WhatsApp."}'; end if;
  return jsonb_build_object('ok', true, 'status', o.status, 'total', o.total_amount, 'note', o.public_note,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at) order by e.created_at), '[]')
                from public.order_events e where e.order_id = o.id));
end $$;

-- Kuota promo terpakai saat pesanan dikonfirmasi; kembali jika dibatalkan atau dihapus.
create or replace function public.orders_promo_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.promo_counted and (tg_op = 'DELETE' or new.status in ('pending','cancelled')) then
    update public.promo_codes set redemption_count = greatest(0, redemption_count - 1) where code = old.promo_code;
    if tg_op = 'UPDATE' then new.promo_counted := false; end if;
  elsif tg_op = 'UPDATE' and not old.promo_counted and new.status in ('confirmed','in_progress','completed') and new.promo_code is not null
        and exists (select 1 from public.promo_codes where code = new.promo_code) then
    update public.promo_codes set redemption_count = redemption_count + 1
      where code = new.promo_code and (max_redemptions is null or redemption_count < max_redemptions);
    if not found then raise exception 'Kuota kode promo % sudah habis.', new.promo_code; end if;
    new.promo_counted := true;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists orders_promo_sync on public.orders;
create trigger orders_promo_sync before update or delete on public.orders for each row execute function public.orders_promo_sync();

revoke execute on function public.norm_phone(text), public.rate_ok(text,int,int), public.orders_promo_sync(),
  public.create_order(text,text,text,text,text,text,text,boolean), public.lookup_order(text,text) from public, anon, authenticated;
grant execute on function public.create_order(text,text,text,text,text,text,text,boolean), public.lookup_order(text,text) to anon, authenticated;


-- ===== 006_event.sql =====
-- 006: info sisa kuota untuk promo, dipakai badge "Event" di navbar. Jalankan setelah 002.
drop function if exists public.public_promos();
create function public.public_promos()
returns table (code text, description text, discount_type text, discount_value integer, valid_until timestamptz, remaining integer)
language sql stable security definer set search_path = '' as $$
  select p.code, p.description, p.discount_type, p.discount_value, p.valid_until,
         case when p.max_redemptions is null then null else p.max_redemptions - p.redemption_count end
    from public.promo_codes p
   where p.active and p.is_public
     and (p.valid_from  is null or p.valid_from  <= now())
     and (p.valid_until is null or p.valid_until >  now())
     and (p.max_redemptions is null or p.redemption_count < p.max_redemptions)
   order by p.created_at desc
   limit 20;
$$;
revoke execute on function public.public_promos() from public, anon, authenticated;
grant execute on function public.public_promos() to anon, authenticated;


-- ===== 007_features.sql =====
-- 007: add-on, tenggat, pembayaran, link hasil, referral, testimoni, demo, log aktivitas,
-- statistik kunjungan, dan notifikasi Telegram. Jalankan setelah 001-006. Aman diulang.
-- Kolom dari 005 (diulang di sini supaya 007 tidak bergantung pada versi 005 yang pernah dijalankan)
alter table public.orders
  add column if not exists consent_at timestamptz,
  add column if not exists public_note text check (public_note is null or char_length(public_note) <= 300),
  add column if not exists promo_counted boolean not null default false;
alter table public.orders
  add column if not exists addons text[] not null default '{}',
  add column if not exists needed_by date,
  add column if not exists estimate_amount integer check (estimate_amount is null or estimate_amount >= 0),
  add column if not exists payment_status text not null default 'unpaid' check (payment_status in ('unpaid','proof_sent','paid')),
  add column if not exists result_url text check (result_url is null or (result_url ~ '^https://[^[:space:]]+$' and char_length(result_url) <= 300)),
  add column if not exists referral_code text unique default ('REF-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6))),
  add column if not exists referred_by uuid references public.orders(id) on delete set null;

create table if not exists public.settings (key text primary key, value text not null default '', updated_at timestamptz not null default now());
create table if not exists public.testimonials (
  id uuid primary key default gen_random_uuid(), name text not null check (char_length(name) between 1 and 60),
  body text not null check (char_length(body) between 5 and 280), rating int not null default 5 check (rating between 1 and 5),
  is_public boolean not null default true, created_at timestamptz not null default now());
create table if not exists public.demos (theme text primary key check (char_length(theme) <= 40),
  url text not null check (url ~ '^https://[^[:space:]]+$' and char_length(url) <= 300));
create table if not exists public.audit_log (id bigserial primary key, at timestamptz not null default now(), actor text not null, action text not null, order_code text, detail text);
create table if not exists public.site_events (day date not null default current_date, name text not null, n integer not null default 0, primary key (day, name));

alter table public.settings enable row level security; alter table public.testimonials enable row level security; alter table public.demos enable row level security;
alter table public.audit_log enable row level security; alter table public.site_events enable row level security;
revoke all on public.settings, public.testimonials, public.demos, public.audit_log, public.site_events from anon, authenticated;
grant select, insert, update, delete on public.settings, public.testimonials, public.demos to authenticated;
grant select on public.audit_log, public.site_events to authenticated;
drop policy if exists "admin settings" on public.settings;       create policy "admin settings" on public.settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin testimonials" on public.testimonials; create policy "admin testimonials" on public.testimonials for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin demos" on public.demos;             create policy "admin demos" on public.demos for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin audit" on public.audit_log;         create policy "admin audit" on public.audit_log for select to authenticated using (public.is_admin());
drop policy if exists "admin events" on public.site_events;      create policy "admin events" on public.site_events for select to authenticated using (public.is_admin());

create or replace function public.price_of(p_key text, p_default int) returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select value::int from public.settings where key = p_key and value ~ '^[0-9]{1,9}$'),
    case p_key when 'price_basic' then 5000 when 'price_interactive' then 15000 when 'price_custom' then 25000
      when 'addon_music' then 5000 when 'addon_photos' then 3000 when 'addon_domain' then 25000 when 'addon_rush' then 10000
      when 'referral_percent' then 10 else p_default end) $$;

create or replace function public.public_settings() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'price_basic', public.price_of('price_basic',5000), 'price_interactive', public.price_of('price_interactive',15000), 'price_custom', public.price_of('price_custom',25000),
    'addon_music', public.price_of('addon_music',5000), 'addon_photos', public.price_of('addon_photos',3000), 'addon_domain', public.price_of('addon_domain',25000), 'addon_rush', public.price_of('addon_rush',10000),
    'referral_percent', public.price_of('referral_percent',10)) $$;
create or replace function public.public_testimonials() returns table (name text, body text, rating int) language sql stable security definer set search_path = '' as $$
  select t.name, t.body, t.rating from public.testimonials t where t.is_public order by t.created_at desc limit 12 $$;
create or replace function public.public_demos() returns table (theme text, url text) language sql stable security definer set search_path = '' as $$
  select d.theme, d.url from public.demos d $$;

create or replace function public.track_event(p_name text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_name not in ('view_home','open_order','pick_basic','pick_interactive','pick_custom','submit_order','view_promo','view_demo') then return; end if;
  if not public.rate_ok('track', 60, 3000) then return; end if;
  insert into public.site_events (day, name, n) values (current_date, p_name, 1) on conflict (day, name) do update set n = public.site_events.n + 1;
end $$;

drop function if exists public.create_order(text,text,text,text,text,text,text,boolean);
create or replace function public.create_order(p_buyer text, p_contact text, p_recipient text, p_service text, p_details text, p_promo text default null,
  p_package text default null, p_consent boolean default false, p_addons text[] default '{}', p_needed_by date default null, p_hp text default null, p_elapsed integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := public.norm_phone(p_contact); v_promo text := nullif(upper(btrim(coalesce(p_promo,''))), '');
  v_addons text[]; v_base int; v_cut int := 0; v_ref uuid; v_code text; v_refcode text; v_pr public.promo_codes; v_est int;
begin
  if coalesce(p_hp,'') <> '' then return '{"ok":true,"order_code":"ZVX-0000-0000000000"}'; end if;   -- jebakan bot: pura-pura berhasil
  if not public.rate_ok('order', 5, 40) then return '{"ok":false,"error":"Terlalu banyak pesanan. Coba lagi 10 menit lagi."}'; end if;
  if coalesce(char_length(btrim(p_buyer)),0) not between 1 and 60 or coalesce(char_length(btrim(p_recipient)),0) not between 1 and 60
     or coalesce(char_length(btrim(p_details)),0) not between 1 and 500 or coalesce(p_package,'') not in ('basic','interactive','custom')
     or coalesce(p_service,'') not in ('birthday-website','friendship-website','digital-gift','other') then
    return '{"ok":false,"error":"Lengkapi formulir dulu."}'; end if;
  if p_consent is not true then return '{"ok":false,"error":"Setujui Syarat dan Kebijakan Privasi dulu."}'; end if;
  if char_length(v_phone) not between 10 and 15 then return '{"ok":false,"error":"Nomor WhatsApp tidak valid."}'; end if;
  if p_elapsed is not null and p_elapsed < 2500 then return '{"ok":false,"error":"Formulir terkirim terlalu cepat. Coba lagi."}'; end if;
  if p_needed_by is not null and (p_needed_by < current_date or p_needed_by > current_date + 365) then
    return '{"ok":false,"error":"Tanggal dibutuhkan tidak valid."}'; end if;
  select coalesce(array_agg(distinct a order by a), '{}') into v_addons from unnest(coalesce(p_addons,'{}')) a;
  if exists (select 1 from unnest(v_addons) a where a not in ('music','photos','domain','rush')) then return '{"ok":false,"error":"Add-on tidak dikenal."}'; end if;
  v_base := public.price_of('price_' || p_package, 0)
          + (select coalesce(sum(public.price_of('addon_' || a, 0)), 0) from unnest(v_addons) a);
  if v_promo like 'REF-%' then
    select o.id into v_ref from public.orders o where o.referral_code = v_promo and o.status in ('confirmed','in_progress','completed')
      and public.norm_phone(o.customer_contact) <> v_phone;
    if v_ref is null then return '{"ok":false,"error":"Kode referral tidak berlaku atau tidak bisa dipakai sendiri."}'; end if;
    v_cut := (v_base::bigint * public.price_of('referral_percent', 10) / 100)::int;
  elsif v_promo is not null then
    select * into v_pr from public.promo_codes p where p.code = v_promo and p.active and (p.valid_from is null or p.valid_from <= now())
      and (p.valid_until is null or p.valid_until > now()) and (p.max_redemptions is null or p.redemption_count < p.max_redemptions);
    if v_pr.id is null then return '{"ok":false,"error":"Kode promo tidak berlaku atau sudah habis."}'; end if;
    v_cut := case v_pr.discount_type when 'percent' then (v_base::bigint * v_pr.discount_value / 100)::int else v_pr.discount_value end;
  end if;
  v_est := greatest(0, v_base - v_cut);
  insert into public.orders (customer_name, customer_contact, service_type, package_name, consent_at, order_notes, promo_code, addons, needed_by, estimate_amount, referred_by)
  values (btrim(p_buyer), v_phone, p_service, p_package, now(), 'Untuk: ' || btrim(p_recipient) || E'\n' || btrim(p_details), v_promo, v_addons, p_needed_by, v_est, v_ref)
  returning order_code, referral_code into v_code, v_refcode;
  return jsonb_build_object('ok', true, 'order_code', v_code, 'estimate', v_est, 'referral_code', v_refcode);
end $$;

create or replace function public.lookup_order(p_code text, p_contact text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  if not public.rate_ok('lookup', 10, 200) then return '{"ok":false,"error":"Terlalu banyak percobaan. Coba lagi 10 menit lagi."}'; end if;
  select * into o from public.orders where order_code = upper(btrim(p_code)) and public.norm_phone(customer_contact) = public.norm_phone(p_contact) and public.norm_phone(p_contact) <> '';
  if o.id is null then return '{"ok":false,"error":"Pesanan tidak ditemukan. Periksa nomor pesanan dan WhatsApp."}'; end if;
  return jsonb_build_object('ok', true, 'status', o.status, 'total', o.total_amount, 'estimate', o.estimate_amount, 'note', o.public_note,
    'payment_status', o.payment_status, 'payment_info', (select value from public.settings where key = 'payment_info'),
    'result_url', o.result_url, 'needed_by', o.needed_by, 'package', o.package_name, 'addons', o.addons,
    'referral_code', case when o.status in ('confirmed','in_progress','completed') then o.referral_code end,
    'referral_uses', (select count(*) from public.orders r where r.referred_by = o.id),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at) order by e.created_at), '[]') from public.order_events e where e.order_id = o.id));
end $$;

create or replace function public.mark_payment_sent(p_code text, p_contact text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.rate_ok('lookup', 10, 200) then return '{"ok":false,"error":"Terlalu banyak percobaan. Coba lagi 10 menit lagi."}'; end if;
  update public.orders set payment_status = 'proof_sent' where order_code = upper(btrim(p_code)) and public.norm_phone(customer_contact) = public.norm_phone(p_contact)
    and payment_status = 'unpaid' and status <> 'cancelled';
  get diagnostics n = row_count;
  if n = 0 then return '{"ok":false,"error":"Tidak bisa diperbarui. Mungkin sudah ditandai atau pesanan dibatalkan."}'; end if;
  return '{"ok":true}';
end $$;

create or replace function public.orders_audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare who text := coalesce(auth.jwt() ->> 'email', 'pengunjung'); d text := '';
begin
  if tg_op = 'INSERT' then insert into public.audit_log (actor, action, order_code, detail) values (who, 'pesanan dibuat', new.order_code, new.package_name); return new;
  elsif tg_op = 'DELETE' then insert into public.audit_log (actor, action, order_code) values (who, 'pesanan dihapus', old.order_code); return old; end if;
  if new.status is distinct from old.status then d := d || 'status ' || old.status || ' → ' || new.status || '; '; end if;
  if new.total_amount is distinct from old.total_amount then d := d || 'total ' || coalesce(old.total_amount::text,'-') || ' → ' || coalesce(new.total_amount::text,'-') || '; '; end if;
  if new.payment_status is distinct from old.payment_status then d := d || 'bayar ' || old.payment_status || ' → ' || new.payment_status || '; '; end if;
  if new.result_url is distinct from old.result_url then d := d || 'link hasil diubah; '; end if;
  if d <> '' then insert into public.audit_log (actor, action, order_code, detail) values (who, 'pesanan diubah', new.order_code, d); end if;
  return new;
end $$;
drop trigger if exists orders_audit on public.orders;
create trigger orders_audit after insert or update or delete on public.orders for each row execute function public.orders_audit();

-- Notifikasi Telegram via pg_net (isi telegram_token dan telegram_chat di tab Pengaturan admin).
do $$ begin create extension if not exists pg_net with schema extensions; exception when others then null; end $$;
create or replace function public.notify_order() returns trigger language plpgsql security definer set search_path = '' as $$
declare tok text := (select value from public.settings where key = 'telegram_token'); chat text := (select value from public.settings where key = 'telegram_chat');
begin
  if coalesce(tok,'') = '' or coalesce(chat,'') = '' then return new; end if;
  begin
    perform net.http_post(url := 'https://api.telegram.org/bot' || tok || '/sendMessage', headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('chat_id', chat, 'text', 'Pesanan baru ' || new.order_code || E'\n' || new.customer_name || ' · ' || coalesce(new.package_name,'-')
        || ' · est. Rp' || coalesce(new.estimate_amount::text,'-') || coalesce(E'\nButuh: ' || new.needed_by::text, '')));
  exception when others then null;   -- notifikasi gagal tidak boleh menggagalkan pesanan
  end;
  return new;
end $$;
drop trigger if exists orders_notify on public.orders;
create trigger orders_notify after insert on public.orders for each row execute function public.notify_order();

revoke execute on function public.price_of(text,int), public.public_settings(), public.public_testimonials(), public.public_demos(), public.track_event(text),
  public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer), public.lookup_order(text,text), public.mark_payment_sent(text,text),
  public.orders_audit(), public.notify_order() from public, anon, authenticated;
grant execute on function public.public_settings(), public.public_testimonials(), public.public_demos(), public.track_event(text),
  public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer), public.lookup_order(text,text), public.mark_payment_sent(text,text) to anon, authenticated;


-- ===== 008_captcha_prepare.sql =====
-- 008: persiapan captcha (AMAN dijalankan sekarang). Batas percobaan per IP tidak dipakai untuk panggilan dari
-- Edge Function (semua datang dari IP fungsi yang sama), tetapi batas global tetap berlaku.
create or replace function public.rate_ok(p_name text, p_ip int, p_all int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare h json := nullif(current_setting('request.headers', true), '')::json;
  k text := p_name || ':' || coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), '?');
  lim int := case when nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' = 'service_role' then p_all else p_ip end;
begin
  perform pg_advisory_xact_lock(hashtext('rate:' || p_name));
  delete from public.rate_hits where at < now() - interval '10 minutes';
  if (select count(*) from public.rate_hits where bucket = k) >= lim
     or (select count(*) from public.rate_hits where bucket like p_name || ':%') >= p_all then return false; end if;
  insert into public.rate_hits (bucket) values (k);
  return true;
end $$;
revoke execute on function public.rate_ok(text,int,int) from public, anon, authenticated;


-- ===== 010_events.sql =====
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


-- ===== 011_channels.sql =====
alter table public.orders add column if not exists telegram_chat_id bigint, add column if not exists telegram_user text;

create or replace function public.public_settings() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'price_basic', public.price_of('price_basic',5000), 'price_interactive', public.price_of('price_interactive',15000), 'price_custom', public.price_of('price_custom',25000),
    'addon_music', public.price_of('addon_music',5000), 'addon_photos', public.price_of('addon_photos',3000), 'addon_domain', public.price_of('addon_domain',25000), 'addon_rush', public.price_of('addon_rush',10000),
    'referral_percent', public.price_of('referral_percent',10),
    'whatsapp', (select value from public.settings where key = 'whatsapp' and value ~ '^62[0-9]{8,13}$'),
    'telegram_bot', (select value from public.settings where key = 'telegram_bot' and value ~ '^[A-Za-z0-9_]{5,32}$'),
    'instagram_user', (select value from public.settings where key = 'instagram_user' and value ~ '^[A-Za-z0-9_.]{1,30}$')) $$;

create or replace function public.bind_telegram(p_code text, p_chat bigint, p_user text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where order_code = upper(btrim(p_code));
  if o.id is null then return '{"ok":false}'; end if;
  update public.orders set telegram_chat_id = p_chat, telegram_user = nullif(left(p_user, 64), '') where id = o.id;
  return jsonb_build_object('ok', true, 'package', o.package_name, 'status', o.status, 'name', o.customer_name);
end $$;

create or replace function public.notify_customer() returns trigger language plpgsql security definer set search_path = '' as $$
declare tok text := (select value from public.settings where key = 'telegram_token'); msg text;
begin
  if new.telegram_chat_id is null or coalesce(tok,'') = '' then return new; end if;
  if new.status is not distinct from old.status and new.public_note is not distinct from old.public_note and new.result_url is not distinct from old.result_url
     and not (new.payment_status = 'paid' and old.payment_status is distinct from 'paid') then return new; end if;
  msg := 'Update pesanan ' || new.order_code || E'\nStatus: ' || case new.status when 'pending' then 'Menunggu konfirmasi' when 'confirmed' then 'Dikonfirmasi'
      when 'in_progress' then 'Sedang dikerjakan' when 'completed' then 'Selesai' else 'Dibatalkan' end
    || case when new.payment_status = 'paid' then E'\nPembayaran: lunas' else '' end
    || coalesce(E'\n' || new.public_note, '') || coalesce(E'\nHasil: ' || new.result_url, '');
  begin
    perform net.http_post(url := 'https://api.telegram.org/bot' || tok || '/sendMessage', headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('chat_id', new.telegram_chat_id, 'text', msg));
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists orders_notify_customer on public.orders;
create trigger orders_notify_customer after update on public.orders for each row execute function public.notify_customer();

revoke execute on function public.bind_telegram(text,bigint,text), public.notify_customer() from public, anon, authenticated;
grant execute on function public.bind_telegram(text,bigint,text) to service_role;
revoke execute on function public.public_settings() from public, anon, authenticated;
grant execute on function public.public_settings() to anon, authenticated;


-- ===== 012_channel_forms.sql =====
do $$ begin
  perform set_config('zvx.was_locked', (not has_function_privilege('anon', 'public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer)', 'execute'))::text, false);
exception when undefined_function then perform set_config('zvx.was_locked', 'false', false);
end $$;

alter table public.orders add column if not exists contact_channel text not null default 'whatsapp' check (contact_channel in ('whatsapp','telegram','instagram'));

create or replace function public.norm_handle(p text) returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(btrim(coalesce(p,'')), '^@', '')) $$;

create or replace function public.order_contact_matches(p_channel text, p_stored text, p_input text) returns boolean language sql immutable set search_path = '' as $$
  select case when p_channel = 'whatsapp' then public.norm_phone(p_stored) = public.norm_phone(p_input) and public.norm_phone(p_input) <> ''
              else p_stored = public.norm_handle(p_input) and public.norm_handle(p_input) <> '' end $$;

drop function if exists public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer);
create or replace function public.create_order(p_buyer text, p_contact text, p_recipient text, p_service text, p_details text, p_promo text default null,
  p_package text default null, p_consent boolean default false, p_addons text[] default '{}', p_needed_by date default null, p_hp text default null, p_elapsed integer default null,
  p_channel text default 'whatsapp')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_channel text := coalesce(nullif(p_channel,''), 'whatsapp'); v_contact text; v_promo text := nullif(upper(btrim(coalesce(p_promo,''))), '');
  v_addons text[]; v_base int; v_cut int := 0; v_ref uuid; v_code text; v_refcode text; v_pr public.promo_codes; v_est int;
begin
  if coalesce(p_hp,'') <> '' then return '{"ok":true,"order_code":"ZVX-0000-0000000000"}'; end if;
  if not public.rate_ok('order', 5, 40) then return '{"ok":false,"error":"Terlalu banyak pesanan. Coba lagi 10 menit lagi."}'; end if;
  if v_channel not in ('whatsapp','telegram','instagram') then return '{"ok":false,"error":"Saluran tidak dikenal."}'; end if;
  if coalesce(char_length(btrim(p_buyer)),0) not between 1 and 60 or coalesce(char_length(btrim(p_recipient)),0) not between 1 and 60
     or coalesce(char_length(btrim(p_details)),0) not between 1 and 500 or coalesce(p_package,'') not in ('basic','interactive','custom')
     or coalesce(p_service,'') not in ('birthday-website','friendship-website','digital-gift','other') then
    return '{"ok":false,"error":"Lengkapi formulir dulu."}'; end if;
  if p_consent is not true then return '{"ok":false,"error":"Setujui Syarat dan Kebijakan Privasi dulu."}'; end if;
  if v_channel = 'whatsapp' then
    v_contact := public.norm_phone(p_contact);
    if char_length(v_contact) not between 10 and 15 then return '{"ok":false,"error":"Nomor WhatsApp tidak valid."}'; end if;
  elsif v_channel = 'telegram' then
    v_contact := public.norm_handle(p_contact);
    if v_contact !~ '^[a-z0-9_]{5,32}$' then return '{"ok":false,"error":"Username Telegram tidak valid (5 sampai 32 huruf, angka, atau garis bawah)."}'; end if;
  else
    v_contact := public.norm_handle(p_contact);
    if v_contact !~ '^[a-z0-9_.]{1,30}$' then return '{"ok":false,"error":"Username Instagram tidak valid."}'; end if;
  end if;
  if p_elapsed is not null and p_elapsed < 2500 then return '{"ok":false,"error":"Formulir terkirim terlalu cepat. Coba lagi."}'; end if;
  if p_needed_by is not null and (p_needed_by < current_date or p_needed_by > current_date + 365) then
    return '{"ok":false,"error":"Tanggal dibutuhkan tidak valid."}'; end if;
  select coalesce(array_agg(distinct a order by a), '{}') into v_addons from unnest(coalesce(p_addons,'{}')) a;
  if exists (select 1 from unnest(v_addons) a where a not in ('music','photos','domain','rush')) then return '{"ok":false,"error":"Add-on tidak dikenal."}'; end if;
  v_base := public.price_of('price_' || p_package, 0)
          + (select coalesce(sum(public.price_of('addon_' || a, 0)), 0) from unnest(v_addons) a);
  if v_promo like 'REF-%' then
    select o.id into v_ref from public.orders o where o.referral_code = v_promo and o.status in ('confirmed','in_progress','completed')
      and not (o.contact_channel = v_channel and o.customer_contact = v_contact);
    if v_ref is null then return '{"ok":false,"error":"Kode referral tidak berlaku atau tidak bisa dipakai sendiri."}'; end if;
    v_cut := (v_base::bigint * public.price_of('referral_percent', 10) / 100)::int;
  elsif v_promo is not null then
    select * into v_pr from public.promo_codes p where p.code = v_promo and p.active and (p.valid_from is null or p.valid_from <= now())
      and (p.valid_until is null or p.valid_until > now()) and (p.max_redemptions is null or p.redemption_count < p.max_redemptions);
    if v_pr.id is null then return '{"ok":false,"error":"Kode promo tidak berlaku atau sudah habis."}'; end if;
    v_cut := case v_pr.discount_type when 'percent' then (v_base::bigint * v_pr.discount_value / 100)::int else v_pr.discount_value end;
  end if;
  v_est := greatest(0, v_base - v_cut);
  insert into public.orders (customer_name, customer_contact, contact_channel, service_type, package_name, consent_at, order_notes, promo_code, addons, needed_by, estimate_amount, referred_by)
  values (btrim(p_buyer), v_contact, v_channel, p_service, p_package, now(), 'Untuk: ' || btrim(p_recipient) || E'\n' || btrim(p_details), v_promo, v_addons, p_needed_by, v_est, v_ref)
  returning order_code, referral_code into v_code, v_refcode;
  return jsonb_build_object('ok', true, 'order_code', v_code, 'estimate', v_est, 'referral_code', v_refcode);
end $$;

create or replace function public.lookup_order(p_code text, p_contact text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  if not public.rate_ok('lookup', 10, 200) then return '{"ok":false,"error":"Terlalu banyak percobaan. Coba lagi 10 menit lagi."}'; end if;
  select * into o from public.orders where order_code = upper(btrim(p_code)) and public.order_contact_matches(contact_channel, customer_contact, p_contact);
  if o.id is null then return '{"ok":false,"error":"Pesanan tidak ditemukan. Periksa nomor pesanan dan kontak yang kamu pakai saat memesan."}'; end if;
  return jsonb_build_object('ok', true, 'status', o.status, 'total', o.total_amount, 'estimate', o.estimate_amount, 'note', o.public_note,
    'channel', o.contact_channel, 'telegram_bound', o.telegram_chat_id is not null, 'order_code', o.order_code,
    'payment_status', o.payment_status, 'payment_info', (select value from public.settings where key = 'payment_info'),
    'result_url', o.result_url, 'needed_by', o.needed_by, 'package', o.package_name, 'addons', o.addons,
    'referral_code', case when o.status in ('confirmed','in_progress','completed') then o.referral_code end,
    'referral_uses', (select count(*) from public.orders r where r.referred_by = o.id),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at) order by e.created_at), '[]') from public.order_events e where e.order_id = o.id));
end $$;

create or replace function public.mark_payment_sent(p_code text, p_contact text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.rate_ok('lookup', 10, 200) then return '{"ok":false,"error":"Terlalu banyak percobaan. Coba lagi 10 menit lagi."}'; end if;
  update public.orders set payment_status = 'proof_sent' where order_code = upper(btrim(p_code)) and public.order_contact_matches(contact_channel, customer_contact, p_contact)
    and payment_status = 'unpaid' and status <> 'cancelled';
  get diagnostics n = row_count;
  if n = 0 then return '{"ok":false,"error":"Tidak bisa diperbarui. Mungkin sudah ditandai atau pesanan dibatalkan."}'; end if;
  return '{"ok":true}';
end $$;

create or replace function public.notify_order() returns trigger language plpgsql security definer set search_path = '' as $$
declare tok text := (select value from public.settings where key = 'telegram_token'); chat text := (select value from public.settings where key = 'telegram_chat');
begin
  if coalesce(tok,'') = '' or coalesce(chat,'') = '' then return new; end if;
  begin
    perform net.http_post(url := 'https://api.telegram.org/bot' || tok || '/sendMessage', headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('chat_id', chat, 'text', 'Pesanan baru ' || new.order_code || E'\n' || new.customer_name || ' · ' || coalesce(new.package_name,'-')
        || ' · est. Rp' || coalesce(new.estimate_amount::text,'-')
        || E'\nSaluran: ' || case new.contact_channel when 'whatsapp' then 'WhatsApp' when 'telegram' then 'Telegram @' || new.customer_contact else 'Instagram @' || new.customer_contact end
        || coalesce(E'\nButuh: ' || new.needed_by::text, '')));
  exception when others then null;
  end;
  return new;
end $$;

revoke execute on function public.norm_handle(text), public.order_contact_matches(text,text,text),
  public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer,text), public.lookup_order(text,text), public.mark_payment_sent(text,text), public.notify_order() from public, anon, authenticated;
grant execute on function public.lookup_order(text,text), public.mark_payment_sent(text,text) to anon, authenticated;

do $$ begin
  if current_setting('zvx.was_locked', true) = 'true' then
    grant execute on function public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer,text) to service_role;
  else
    grant execute on function public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer,text) to anon, authenticated, service_role;
  end if;
end $$;
