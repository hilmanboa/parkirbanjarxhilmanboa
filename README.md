# PARKIR BANJAR — Lost & Found Management (Firebase Spark)

Aplikasi web responsif untuk pencatatan barang titipan dan barang tertinggal. Aplikasi menggunakan Firebase Authentication dan Cloud Firestore untuk akun serta data, dan Cloudinary Unsigned Upload Preset untuk foto. Firebase Storage tidak digunakan sehingga Firebase tetap pada paket Spark.

## Fitur
- Login username: `hilman`, `dadan`, `feri`, `tri`, `natan` (username dipetakan ke email internal Firebase).
- Semua lima akun menggunakan role `admin` dan `active: true`.
- Dashboard total barang, belum diambil, sudah diserahkan, dan barang masuk hari ini.
- Catat barang titipan / tertinggal, kategori, lokasi, ciri-ciri, dan keterangan.
- Kode pencatatan otomatis.
- Detail, edit, hapus, dan proses serah-terima barang.
- Riwayat aktivitas admin yang tersinkron real-time.
- Pencarian dan filter jenis, kategori, status.
- Export CSV yang dapat dibuka di Excel.
- Sinkronisasi real-time antar perangkat yang login.
- Foto barang saat dicatat diunggah ke Cloudinary.
- Foto bukti pengambilan wajib diunggah sebelum status barang diubah menjadi Diambil.

## 1. Konfigurasi Firebase
Project yang dipakai: `parkir-banjar`.
File `firebase-config.js` sudah diisi dari konfigurasi Web App yang diberikan di percakapan. Jika API key ternyata berbeda saat diuji, salin ulang konfigurasi dari Firebase Console → Project settings → General → Your apps → SDK setup and configuration.

Aktifkan **Authentication → Sign-in method → Email/Password** dan siapkan Cloud Firestore.

## 2. Akun login
Buat lima akun ini di Firebase Authentication → Users:

| Username | Email internal Firebase |
|---|---|
| `hilman` | `hilman@parkirbanjar.id` |
| `dadan` | `dadan@parkirbanjar.id` |
| `feri` | `feri@parkirbanjar.id` |
| `tri` | `tri@parkirbanjar.id` |
| `natan` | `natan@parkirbanjar.id` |

Gunakan password yang sudah ditetapkan untuk akun masing-masing. Jangan menaruh password di source code.

Di Firestore, koleksi `users` harus memiliki dokumen dengan Document ID sama persis dengan UID Firebase Authentication masing-masing. Field yang wajib:
- `name` (string): nama petugas, misalnya `Hilman`.
- `email` (string): email internal akun.
- `role` (string): `admin`.
- `active` (boolean): `true`.

Aplikasi membaca field `name` (dan tetap mendukung `displayName` sebagai fallback).

## 3. Firestore Security Rules
Buka Firestore Database → Rules, tempel isi file `firestore.rules`, lalu tekan **Publish**. Rules ini mengizinkan akun login yang profilnya aktif dan role `admin` untuk membaca/mengelola `items`, membaca/membuat `activity_logs`, serta mengelola profil `users`.

## 4. Jalankan di Termux (Android)
Ekstrak ZIP, masuk ke folder `PARKIR-BANJAR`, lalu jalankan:

```bash
pkg update -y
pkg install python -y
cd ~/storage/downloads/PARKIR-BANJAR
python -m http.server 8080
```

Jika folder hasil ekstrak berada di lokasi lain, sesuaikan perintah `cd`. Buka browser HP dan kunjungi:

`http://127.0.0.1:8080`

Jangan membuka `index.html` langsung dengan `file://`, karena aplikasi menggunakan JavaScript module.

## 5. Struktur Firestore
- `users/{uid}`: profil admin (`name`, `email`, `role`, `active`).
- `items/{autoId}`: data barang, kode, status, petugas, dan data serah-terima.
- `activity_logs/{autoId}`: catatan barang masuk, edit, hapus, dan serah-terima.

## Catatan
- Password awal yang sama atau sederhana tidak aman untuk operasional. Gunakan password unik dan kuat pada setiap akun.
- Firebase Web API key memang terlihat di frontend; keamanan data ditegakkan oleh Authentication dan Firestore Security Rules. Jangan pernah memasukkan service-account key atau Firebase Admin SDK ke source frontend.
- Uji login setiap akun, tambah/edit/hapus barang, serah-terima, riwayat, dan sinkronisasi di dua perangkat sebelum dipakai operasional.


## Foto melalui Cloudinary (tanpa Firebase Storage)
Aplikasi memakai Cloudinary Unsigned Upload Preset untuk foto. Firebase Storage tidak digunakan.

Konfigurasi ada di `cloudinary-config.js`:
- `cloudName`: `usp9fzgj`
- `uploadPreset`: `parkir-banjar` (harus sama persis dengan preset Cloudinary dan mode-nya **Unsigned**).

Fitur foto:
- Foto barang saat pencatatan baru wajib diisi.
- Foto bukti pengambilan wajib diisi sebelum status diubah menjadi `Diambil`.
- Foto tersimpan sebagai URL dan `public_id` di dokumen Firestore, sedangkan file gambar disimpan di Cloudinary.
- Foto dapat dilihat dari halaman Detail barang.
- Format yang diterima: JPG/JPEG, PNG, WEBP; ukuran maksimal 8 MB per foto.
- Folder Cloudinary: `parkir-banjar/barang-masuk` dan `parkir-banjar/bukti-pengambilan`.

### Pengaturan Cloudinary yang perlu diperiksa
1. Upload Preset `parkir-banjar` harus memakai Signing Mode **Unsigned**.
2. Batasi format file ke JPG, PNG, WEBP dan ukuran file maksimum 8 MB bila opsi tersedia.
3. Jangan memasukkan API Secret ke source code. Upload unsigned tidak memerlukan API Key atau API Secret.
4. Foto yang diunggah merupakan aset cloud publik melalui URL. Hindari memotret wajah, kartu identitas, atau data pribadi yang tidak diperlukan.

Catatan: menghapus catatan Firestore tidak otomatis menghapus file dari Cloudinary. Penghapusan file cloud memerlukan proses server-side bertanda tangan; jangan menaruh API Secret di browser.


## V5.8 — Pengelolaan Riwayat Aktivitas
- Akun `hilman@parkirbanjar.id` dapat memilih dan menghapus satu/beberapa aktivitas, atau menghapus seluruh dokumen `activity_logs`.
- Penghapusan riwayat tidak menghapus dokumen `items`, foto Cloudinary, maupun akun petugas.
- Terapkan `firestore.rules` terbaru melalui Firebase Console > Firestore Database > Rules sebelum menguji fitur hapus.
- Akses hapus juga dibatasi di Firestore Rules; menyembunyikan tombol pada UI bukan satu-satunya pengaman.
