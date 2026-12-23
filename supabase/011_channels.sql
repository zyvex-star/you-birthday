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
