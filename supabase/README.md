# Supabase setup

1. Buat project Supabase.
2. Buka SQL Editor lalu jalankan `schema.sql`. Gunakan project baru; tabel yang sudah ada tidak ikut diubah (`create table if not exists`). Untuk project lama, tambahkan constraint dan kolom secara manual, atau backup lalu buat ulang tabelnya.
3. Jalankan `002_announcements_promos.sql` (pengumuman, promo publik, announcement otomatis saat kode promo dibuat, dan Realtime), lalu `003_price_discount.sql` (kolom harga normal untuk fitur potong harga dan gratis), lalu `004_suggestions.sql` (kotak saran dari pengunjung).
4. URL dan publishable key project ini sudah terpasang di `assets/js/supabase.js`. Key ini memang boleh publik; yang tidak boleh publik hanya `service_role`.
5. Jangan pernah menaruh `service_role` key di kode frontend, GitHub, atau GitHub Pages.
6. Buat akun admin pertama, lalu beri `app_metadata.role = "admin"` lewat proses server (SQL Editor atau Admin API), bukan dari form di browser.
7. Login di `/admin/`. Saat pertama kali, panel menampilkan QR untuk mengaktifkan MFA (TOTP); setelah itu setiap login meminta kode 6 digit. Policy admin mensyaratkan sesi `aal2` untuk akun admin. jadi admin tanpa MFA tidak bisa membaca atau mengubah data.
8. Buat pemesanan, validasi promo, dan pencarian pesanan lewat Supabase Edge Functions (lihat di bawah), lengkap dengan rate limit dan validasi input.

## Yang diperketat di `schema.sql`

| Area | Perlindungan |
| --- | --- |
| Akses anonim | Tidak ada. Semua hak `anon` dan `authenticated` dicabut lalu diberikan ulang seminimal mungkin; objek baru juga tidak otomatis terbuka. |
| RLS | Aktif dan dipaksa (`force row level security`) di semua tabel. |
| Admin | Dicek lewat `public.is_admin()`: `app_metadata.role = 'admin'` (tidak bisa diedit user) dan sesi MFA `aal2`. |
| Nomor pesanan | Acak 12 karakter (`ZVX-XXXXXXXXXXXX`), bukan urutan, sehingga tidak bisa ditebak atau dienumerasi. |
| Validasi data | Panjang teks, format kode, rentang harga, persen maksimal 100, jendela tanggal promo, dan kuota promo dicek di database. |
| Identitas pesanan | `id`, `order_code`, `created_at` tidak bisa diubah setelah dibuat. |
| Riwayat status | Dicatat otomatis oleh trigger dan bersifat append-only (tidak bisa diubah atau dihapus langsung). |
| Pemakaian promo | `redeem_promo()` atomik, sehingga dua permintaan bersamaan tidak bisa melewati kuota. |
| Pencarian pelanggan | `lookup_order_public()` wajib kode pesanan dan kontak yang cocok, hanya mengembalikan kolom minimum. |
| Fungsi | Semua memakai `search_path = ''`. Fungsi yang menyentuh data pelanggan hanya bisa dipanggil `service_role`. |

## Edge Function yang masih perlu kamu buat

`redeem_promo` dan `lookup_order_public` sengaja tidak bisa dipanggil dari browser. Panggil dari Edge Function memakai `service_role` (disimpan sebagai secret Supabase, bukan di repo), dan tambahkan:

- rate limit per IP (misalnya 10 permintaan per menit untuk pencarian pesanan),
- validasi input dan batas ukuran body,
- respons yang sama untuk "pesanan tidak ada" dan "kontak tidak cocok",
- CORS yang hanya mengizinkan domain situsmu.

## Catatan

- Header seperti `X-Frame-Options` / `frame-ancestors` tidak bisa diset lewat `<meta>` di GitHub Pages. Jika memakai Cloudflare, tambahkan lewat Transform Rules.
- Jika admin terkunci setelah schema ini dijalankan, penyebab paling umum adalah akunnya belum mengaktifkan MFA.

## Perintah SQL untuk menjadikan akun sebagai admin

Buat user dulu di Authentication → Users (centang Auto Confirm), lalu jalankan di SQL Editor:

```sql
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
 where email = 'emailkamu@contoh.com';
```

Setelah itu logout dan login lagi supaya token memuat peran admin.

## Pengumuman dan notifikasi

- Admin menerbitkan pengumuman di tab **Pengumuman**; pengunjung yang sedang membuka situs langsung melihat notifikasi gaya iOS (Realtime), dan isinya masuk ke lonceng.
- Saat admin membuat kode promo publik, trigger `promo_codes_announce` otomatis membuat pengumuman sistem. Promo privat (kotak "Umumkan ke publik" tidak dicentang) tidak diumumkan.
- Jika notifikasi tidak muncul real-time, pastikan `002_announcements_promos.sql` sudah dijalankan penuh (bagian Realtime di akhir file); situs tetap memeriksa pengumuman baru tiap 60 detik sebagai cadangan.

## Kotak saran

- Halaman `/saran/` menyimpan masukan pengunjung ke tabel `suggestions`. Pengunjung hanya boleh mengirim (tidak bisa membaca saran orang lain), dan hanya kolom jenis, nama, kontak, pesan yang bisa mereka isi.
- Perlindungan spam: kolom jebakan tersembunyi (honeypot), jeda 60 detik per perangkat, dan pembatas 20 saran per menit untuk seluruh situs di database.
- Admin membaca di tab **Saran** (ada lencana jumlah yang belum dibaca), bisa menandai dibaca, membalas lewat WhatsApp bila ada nomor, dan menghapus.

## Pesanan online (wajib)

Jalankan `005_orders_live.sql` di SQL Editor. Ini mengaktifkan pencatatan pesanan dari beranda, Cek pesanan, dan kuota promo (tidak perlu Edge Function). Jalankan lagi jika `schema.sql` diulang.

## Badge Event di navbar

Jalankan `006_event.sql` (sekali, setelah 002). Badge "Event" tampil otomatis jika ada promo publik yang dibatasi waktu atau kuota, lengkap dengan hitung mundur, dan hilang sendiri saat promonya berakhir. Buat promo dengan "berlaku sampai" atau "kuota" di panel admin tab Promo.

## Fitur lanjutan (007)

Jalankan `007_features.sql` sekali setelah 001-006. Isinya: add-on dan estimasi harga yang dihitung di server, tanggal dibutuhkan, pembayaran, link hasil + QR, referral, testimoni, link demo, log aktivitas, statistik kunjungan, dan notifikasi Telegram.

Lalu di panel admin, tab **Pengaturan**: isi harga, cara pembayaran, dan (opsional) token bot serta chat ID Telegram. Notifikasi Telegram butuh ekstensi `pg_net` (Supabase: Database, Extensions). Tanpa token, pesanan tetap berjalan normal.

Belum termasuk: CAPTCHA. Turnstile butuh secret key dan verifikasi di server (Edge Function). Sementara itu formulir dijaga batas percobaan, kolom jebakan bot, dan batas waktu isi minimal.

## Captcha (Cloudflare Turnstile)

1. Site key sudah terpasang di `assets/js/main.js` (`TURNSTILE_SITEKEY`). Kosongkan untuk mematikan captcha.
2. Supabase > Edge Functions > Secrets: tambahkan `TURNSTILE_SECRET` (Secret Key dari Cloudflare, JANGAN ditaruh di file situs).
3. Supabase > Edge Functions > Deploy a new function > Via Editor, nama `create-order`, tempel isi `functions/create-order/index.ts`. Di pengaturan fungsi, matikan **Verify JWT**.
4. Jalankan `008_captcha_prepare.sql` di SQL Editor.
5. Uji dari situs: kirim satu pesanan. Pastikan tercatat di panel admin.
6. Jalankan `009_captcha_lock.sql`. Setelah ini pesanan hanya bisa lewat Edge Function, sehingga captcha tidak bisa dilewati.

## Saluran pesan: Telegram dan Instagram (011)

1. Jalankan `011_channels.sql`.
2. Buat fungsi `telegram-webhook` (Edge Functions, Via Editor) dari `functions/telegram-webhook/index.ts`, matikan **Verify JWT**. Tambah secret `TELEGRAM_WEBHOOK_SECRET` (teks acak panjang, huruf/angka/_/-).
3. Daftarkan webhook, buka di browser (ganti TOKEN, URLFUNGSI, RAHASIA):
   `https://api.telegram.org/botTOKEN/setWebhook?url=URLFUNGSI&secret_token=RAHASIA`
4. Admin, tab Pengaturan: isi username bot Telegram dan akun Instagram. Tombolnya muncul sendiri setelah pesanan terkirim.

Telegram: pelanggan menekan tombol, bot menyambungkan chat ke pesanan, lalu status pesanan dikirim otomatis. Instagram hanya membuka DM akun resmi (isi pesan otomatis tersalin); balasan dikelola manual di aplikasi Instagram.
