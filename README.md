# Mori Bites

Website demo responsif untuk toko makanan dan minuman Mori Bites, dengan gaya olive dan cream yang mengikuti mockup referensi.

## Menjalankan

Jalankan lewat server lokal, jangan buka `index.html` langsung dengan `file://`. Dari folder project, jalankan `php -S localhost:8000`, lalu buka `http://localhost:8000`. Jika membuka file langsung, navigasi halaman tetap relatif, tetapi Google OAuth sengaja meminta server HTTP karena Supabase tidak menerima `file://` sebagai redirect.

## Menyiapkan Supabase Auth

1. Buka project Supabase, masuk ke **SQL Editor**, lalu jalankan `supabase/schema.sql`.
2. Jalankan `supabase/notifications.sql` sesudahnya. File ini menambahkan katalog, keranjang akun (`carts`/`cart_items`), alamat, order, item pesanan, notifikasi, delivery log, RLS, dan fungsi order idempotent.
3. Di **Authentication → URL Configuration**, atur Site URL ke alamat website aktif dan izinkan `http://localhost:8000/` sebagai Redirect URL saat development.
4. Di **Authentication → Providers → Google**, aktifkan Google dan isi OAuth Client ID serta Client Secret dari Google Cloud. Tambahkan `http://localhost:8000` sebagai Authorized JavaScript origin di Google OAuth client, dan callback Supabase `https://uoabktuyalvwipqmvibo.supabase.co/auth/v1/callback` sebagai Authorized redirect URI. Supabase mengembalikan error `provider is not enabled` sampai Google diaktifkan dan kredensial disimpan.
5. Login Google pelanggan membuat profil dengan nama/email/avatar provider. Pelanggan dapat memesan tanpa akun atau masuk Google untuk menyimpan riwayat.
6. Daftarkan/verifikasi akun `admin.moribites@gmail.com` di Supabase Auth, lalu promosikan akun yang benar-benar kamu miliki di SQL Editor: `update public.profiles set role = 'admin' where email = 'admin.moribites@gmail.com';`. Role pelanggan tidak dapat dinaikkan dari browser.
7. Pelanggan menggunakan `/login/` untuk Google OAuth atau memilih guest checkout. Masuk admin dari `/admin/login/` dengan email/password Auth; Google OAuth tidak memberi akses dashboard. Dashboard admin berada di `/admin/dashboard/`. Email awal disetel di `supabase-config.js` dan dapat diubah.

## Menyiapkan notifikasi email, WhatsApp, dan dashboard

1. Deploy Edge Function `order-notifications` ke project Supabase dengan Supabase CLI: `supabase link --project-ref uoabktuyalvwipqmvibo`, lalu `supabase functions deploy order-notifications`. Jalankan dari folder project ini.
2. Di **Edge Functions → Secrets**, tambahkan `RESEND_API_KEY`, `RESEND_FROM`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_NAME`, dan `WHATSAPP_TEMPLATE_LANGUAGE`. Nama variabel contoh ada di `supabase/functions/.env.example`. Jangan menaruh secret di JavaScript/frontend.
3. Resend memerlukan API key serta alamat sender/domain terverifikasi. WhatsApp memerlukan Meta Cloud API yang sudah diaktifkan dan template notifikasi pesanan yang disetujui; template body harus menyediakan satu placeholder untuk ringkasan order.
4. Masuk sebagai admin, buka **Admin → Pengaturan → Notifikasi pesanan baru**, lalu isi email/nomor WhatsApp tujuan dan pilih saluran aktif. Dashboard aktif secara default.
5. Percobaan gagal dan status tiap provider tercatat di riwayat. Admin dapat mencoba ulang dari dashboard atau tabel riwayat. Status `uncertain` meminta konfirmasi karena timeout bisa terjadi setelah provider menerima pesan.

Nomor pesanan dan total menu dihitung di database; checkout memakai kunci unik agar klik berulang tidak membuat pesanan ganda. Pesanan guest mendapat kode klaim acak (hash tersimpan di database), diperlukan bersama nomor pesanan untuk melihat status atau mengklaimnya ke akun Google. Pesanan tidak digabung otomatis berdasarkan nama/nomor telepon. Notifikasi dashboard disimpan di database dan dapat diperbarui realtime ketika admin online. Resend menerima idempotency key agar percobaan email tidak mengirim duplikat. WhatsApp Cloud API tidak menyediakan idempotency key yang sama pada alur ini; hasil timeout ditandai `uncertain` dan retry memerlukan konfirmasi admin.

Website memakai Project URL dan publishable key di `supabase-config.js`. Publishable key memang digunakan di browser; jangan menaruh secret/service_role key di file frontend.

## Fitur demo

- Katalog makanan dan minuman, filter kategori, dan keranjang.
- Guest checkout tanpa login atau login Google melalui Supabase Auth; profil, alamat, riwayat, serta keranjang akun disimpan terpisah per pengguna.
- Pelacakan/klaim pesanan guest dengan nomor order dan kode klaim sekali tampil.
- Checkout dengan alamat, nomor WhatsApp, dan catatan pesanan.
- Pembatalan 15 menit memakai timestamp database dan perubahan status dari panel Admin.
- Panel Admin dengan Dashboard, Produk, Kategori, Pesanan, Pelanggan, Delivery, Promo, dan Pengaturan.
- CRUD demo untuk produk, kategori, dan promo, serta pengaturan profil toko dan ongkir dasar.
- Riwayat pelanggan dan status pesanan/pengiriman pada tabel admin.
- Layout responsif untuk ponsel dan desktop.
- Tampilan foto hero dan foto produk yang diambil dari mockup sebagai aset lokal, dengan emoji sebagai fallback jika gambar gagal dimuat.
- Animasi section berjalan sebagai peningkatan visual; CSS menjaga konten tetap terlihat walau JavaScript/reveal observer tidak berjalan.

## Batasan saat ini

Sebelum SQL, Edge Function, provider secrets, domain/template, serta alamat penerima dikonfigurasi, checkout database dan pengiriman email/WhatsApp belum aktif. Keranjang guest disimpan di browser; keranjang akun tersinkron ke database setelah migrasi dijalankan. CRUD katalog admin pada frontend ini masih memakai penyimpanan lokal. Ongkir sesuai jarak tetap ditetapkan admin.
