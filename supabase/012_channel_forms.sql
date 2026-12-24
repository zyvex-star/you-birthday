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
