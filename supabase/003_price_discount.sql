-- ZVX You Birthday — 003: potongan harga dan gratis dari panel admin
-- Jalankan setelah schema.sql dan 002. Aman dijalankan ulang.

-- total_amount = harga akhir yang dibayar pelanggan.
-- original_amount = harga normal sebelum dipotong (terisi hanya jika ada potongan).
alter table public.orders
  add column if not exists original_amount integer;

alter table public.orders
  drop constraint if exists orders_original_amount_check;
alter table public.orders
  add constraint orders_original_amount_check
  check (original_amount is null or (original_amount between 0 and 100000000));

-- Harga akhir tidak boleh melebihi harga normal.
alter table public.orders
  drop constraint if exists orders_discount_consistent;
alter table public.orders
  add constraint orders_discount_consistent
  check (original_amount is null or total_amount is null or total_amount <= original_amount);

-- Hak akses tabel sudah mencakup kolom baru; RLS tetap hanya mengizinkan admin (MFA).
