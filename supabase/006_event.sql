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
