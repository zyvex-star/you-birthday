# ZVX You Birthday

Website statis awal untuk brand ZVX You Birthday.

## Stack
- HTML5, CSS3, JavaScript
- Logo PNG transparan (`assets/img/logo-lockup.png`) dan ikon favicon (`assets/img/icon-*.png`, `favicon.ico`)
- GitHub Pages
- SEO metadata, JSON-LD, sitemap, robots.txt

## Menjalankan lokal
Buka `index.html` di browser, atau jalankan server lokal:

```bash
python -m http.server 8080
```

Buka `http://localhost:8080`.

## Sebelum publikasi
1. Ganti nomor WhatsApp `6280000000000` di `assets/js/main.js` dengan nomor bisnis.
2. Pastikan URL canonical, sitemap, dan Open Graph sesuai URL repository final.
3. Hubungkan `/orders/`, `/promo/`, dan `/admin/` ke backend sebelum mengaktifkan fitur transaksi.
4. Jangan menaruh password, token, database credentials, atau rahasia lain di file frontend.

## Keamanan penting
Semua halaman memakai Content Security Policy lewat `<meta>`: tanpa script atau style inline, hanya memuat dari domain sendiri, `esm.sh` (Supabase SDK, versi dipin), dan Google Fonts. Three.js dan partikel di hero sudah dihapus, jadi tidak ada lagi dependensi CDN untuk dekorasi.

GitHub Pages hanya meng-host file statis. Halaman admin yang aman membutuhkan backend seperti Cloudflare Workers untuk autentikasi, otorisasi, validasi, rate limiting, dan akses database. Halaman admin saat ini sengaja berupa placeholder, bukan login palsu.

## Supabase

Supabase setup files are in `supabase/`. Configure the project URL and anon/publishable key in `assets/js/supabase.js`, then run `supabase/schema.sql` in the Supabase SQL Editor. Public order lookup and promo validation still require Edge Functions; do not expose the service-role key in frontend files.

## Fitur terbaru
- Panel admin (`/admin/`): login + MFA, ringkasan, pesanan, promo, pengumuman.
- Tema terang/gelap (mengikuti sistem, bisa diganti dari header), splash screen sekali per sesi.
- Lonceng notifikasi, pengumuman gaya iOS real-time, dan pesan sambutan sesuai jam dan hari.
- Menu Promo dan Cek pesanan di navbar.
- Admin bisa memotong harga pesanan (Rp atau persen), menggratiskan, dan membatalkan potongan; butuh `supabase/003_price_discount.sql`.
- Header mengikuti tema: terang di mode terang, gelap di mode gelap, dengan varian logo masing-masing.
- Menu **Saran** di navbar (`/saran/`) + tab Saran di admin (butuh `supabase/004_suggestions.sql`).
- Animasi notifikasi gaya iOS: masuk dengan pegas, geser atau lempar ke atas untuk menutup, tarik ke bawah terasa berat lalu kembali, ketuk untuk membuka daftar, notifikasi baru menggantikan yang lama.
