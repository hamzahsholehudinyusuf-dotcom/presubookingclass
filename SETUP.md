# President University Room Booking (v8)

Portal mahasiswa (ajukan peminjaman, check-in) + portal admin (persetujuan). Pencocokan ruangan otomatis (metode C).

## 1. Supabase (sekali saja)
1. Buat proyek di supabase.com.
2. SQL Editor > New query: jalankan `supabase/schema.sql`, lalu `supabase/jadwal_kuliah.sql`.
3. Authentication > Users > Add user > Create new user: email admin (default `admin@gmail.com`), password kuat, centang Auto Confirm User.
4. Authentication > Sign In / Providers > Email: aktifkan provider, matikan Confirm email (uji coba). Untuk pemakaian resmi aktifkan lagi dengan SMTP sendiri.
5. Project Settings > API: salin Project URL dan anon public key.

## 2. Netlify
Variabel lingkungan: `VITE_SUPABASE_URL` (tanpa garis miring di akhir) dan `VITE_SUPABASE_ANON_KEY`.
Build command `npm run build`, publish directory `dist`.
File `public/_redirects` meneruskan `/supabase/*` ke proyek Supabase; ganti alamat di dalamnya jika proyek Anda berbeda.

## 3. Lokal
`npm install`, salin `.env.example` menjadi `.env`, isi nilainya, lalu `npm run dev`.

## Aturan
- Daftar hanya `@student.president.ac.id` dan email admin. Admin diatur di tabel `admins` dan `ADMIN_EMAIL` di `src/App.tsx`.
- Check-in dibuka 15 menit sebelum mulai dan ditutup 1 menit sebelum mulai; yang terlewat batal otomatis.
- Ruangan: `src/rooms.ts` dan tabel `rooms` (dari workbook). Jadwal kuliah: tabel `class_schedule`.
- Foto gedung dan logo: taruh `gedung-pu.jpg` dan `logo-pu.png` di folder `public`.
