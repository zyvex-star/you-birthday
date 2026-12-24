-- 009: KUNCI. Jalankan HANYA setelah Edge Function create-order aktif dan pesanan lewat situs sudah teruji.
-- Setelah ini pesanan hanya bisa dibuat lewat Edge Function (yang memeriksa captcha).
-- Untuk membuka kembali: grant execute on function public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer,text) to anon, authenticated;
revoke execute on function public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer,text) from public, anon, authenticated;
grant execute on function public.create_order(text,text,text,text,text,text,text,boolean,text[],date,text,integer,text) to service_role;
