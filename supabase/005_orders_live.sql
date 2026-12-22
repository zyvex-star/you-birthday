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
