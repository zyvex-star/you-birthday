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
