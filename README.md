# CLARA · IoT Control Room

Website full-stack lokal untuk **Chromatic Load-aware Automated Robotic Assortment**, pengembangan robotic arm CITRA berbasis ESP32 dan PCA9685.

## Menjalankan

Persyaratan: **Node.js 24 LTS** dan npm. SQLite menggunakan modul bawaan `node:sqlite`.

```powershell
npm install
npm run dev
```

Buka **http://127.0.0.1:5173**. API berjalan di `127.0.0.1:3001`.

Untuk satu server dengan hasil build:

```powershell
npm run build
npm start
```

Buka **http://127.0.0.1:3001**. Jalankan salah satu mode di atas, bukan keduanya sekaligus pada port API yang sama.

### Akun awal

| Peran | Username | Password awal |
|---|---|---|
| Admin | `admin` | `ClaraAdmin2026!` |
| Pengamat | `pengamat` | `ClaraView2026!` |

Salin `.env.example` menjadi `.env` untuk konfigurasi. `ADMIN_PASSWORD` dan `VIEWER_PASSWORD` diterapkan **hanya saat akun pertama kali dibuat**. Password disimpan sebagai hash bcrypt, sesi menggunakan cookie HttpOnly. Menu login menampilkan kredensial default untuk kemudahan demo lokal; nilainya tidak mengikuti perubahan `.env`.

Database dibuat otomatis di `data/clara.sqlite`. Tidak ada riwayat buatan untuk mengisi hari-hari sebelumnya. Simulator mulai merekam sejak server dijalankan, setiap dua detik selama sumber simulator dipilih. Proses otomatis menunggu tombol **Mulai otomatis**.

## Halaman

| URL | Fitur |
|---|---|
| `/`, `/dashboard` | Portal utama: profil akun, pencarian kartu aplikasi, ringkasan perangkat, dan akses seluruh workspace |
| `/operations` | Robot Operations / Control room: status robot, ringkasan parameter, grafik daya, hasil pemilahan, aktivitas, alur proses |
| `/monitoring` | Sensor warna, IR break-beam, gripper feedback, INA226 |
| `/monitoring/color`, `/monitoring/gripper`, `/monitoring/power` | Sub-dashboard sensor: nilai terbaru, historis, statistik, dan export |
| `/control` | Mode otomatis/manual, start/stop, sudut perintah enam servo, status dan riwayat eksekusi |
| `/diagnostics` | Perintah uji kanal individual, pembacaan suplai bersama, hasil perintah diagnostik |
| `/history` | Filter 1/3/7/14/30 hari; rata-rata, minimum, maksimum, jumlah data, waktu pembaruan, grafik |
| `/data` | Export CSV, template XLSX, pratinjau dan validasi import, deduplikasi, transaksi penyimpanan |
| `/reports` | Laporan periode terpilih, tabel statistik, grafik, hasil pemilahan; cetak/simpan PDF melalui browser |
| `/settings` | Pemilihan sumber simulator/perangkat, status akun dan daftar endpoint firmware |
| `/account` | Nama tampilan dan penggantian password; penggantian password membatalkan seluruh sesi akun |
| `/notifications` | Gangguan sistem, label sumber, serta status dibaca per pengguna |
| `/cycles` | Riwayat pemilahan, filter periode/sumber/warna/status, statistik dan pagination |

Portal menampilkan empat kartu ikon + nama. Arahkan pointer atau fokus keyboard untuk membaca penjelasan; pada perangkat sentuh gunakan tombol info. Tombol matahari/bulan di kanan bawah mengubah tema dan menyimpan pilihan pada browser.

Notifikasi saat ini mencatat koneksi ESP32 yang pernah terhubung lalu kehilangan telemetri, perintah timeout/gagal, dan siklus perangkat gagal. Halaman notifikasi memperbarui data setiap lima detik; belum menggunakan push notification atau email. Nama tampilan muncul pada profil/sapaan portal, sementara username tetap menjadi identitas login dan audit.

Catatan serah-terima pengembangan: **[docs/PROGRES-DAN-LANJUTAN.md](docs/PROGRES-DAN-LANJUTAN.md)**.

## Alur demo

1. Masuk sebagai admin. Sumber awal adalah **simulator**, dengan label jelas pada dashboard.
2. Pilih kartu **Operasi Robot**, lalu klik **Mulai otomatis**; tiap tahap simulasi berlangsung dua detik.
3. Perhatikan status proses, gaya, daya, kategori warna, dan jumlah siklus selesai.
4. Hentikan proses, pilih mode manual di Kontrol Robot, lalu kirim sudut kanal atau uji diagnostik.
5. Buka Historis untuk melihat pengukuran yang tersimpan dan export CSV.
6. Download template di Kelola Data, isi sheet `Pengukuran`, unggah, tinjau validasi, kemudian simpan.
7. Pilih sumber **Data impor** di Historis atau Laporan untuk melihat hasil impor.
8. Buka Laporan, pilih periode, lalu **Cetak / simpan PDF**. Pilih tujuan “Simpan sebagai PDF” pada dialog browser.
9. Masuk sebagai pengamat untuk menguji pembatasan kontrol dan impor. Backend tetap menolak perintah akun pengamat meskipun dikirim langsung melalui API.

## Data dan satuan

### Portal dan sesi bersama

Setelah login, halaman utama menampilkan portal bergaya peluncur aplikasi: **Operasi Robot**, **Monitoring Sensor**, **Data & Laporan**, dan **Pengaturan Sistem**. Setiap modul mempunyai identitas, aksen warna, dan sidebar sendiri. Gunakan **Kembali ke Portal** atau **Pindah aplikasi** untuk berpindah workspace.

Semua modul memakai satu sesi server (cookie HttpOnly) pada domain yang sama. Refresh, deep link, dan tab baru tidak memerlukan login ulang selama sesi masih berlaku. Logout membatalkan sesi server; tab lain kembali ke login saat memvalidasi sesi/polling. Hak akses tetap ditegakkan pada API. Ini autentikasi terpusat untuk modul satu aplikasi, bukan implementasi federasi SSO OAuth/OIDC lintas website independen. Struktur satu alamat utama mengikuti ketentuan PDF.

- `voltage`: V; `current`: A; `power`: W; `energy`: Wh.
- `grip_force`: N; hanya kirim nilai sensor fisik setelah kalibrasi ke Newton. Simulator menggunakan model, bukan pengukuran.
- `presence`: 0 atau 1 (`bool`).
- `red`, `green`, `blue`: pembacaan kanal (`raw`).
- Sumber data: `simulator`, `device`, dan `import`, disimpan dan difilter terpisah.
- Statistik dihitung dari seluruh baris pada periode, grafik historis menggunakan rata-rata per interval agar ukuran respons terkendali.
- Pengukuran mempunyai `device_id`, `sensor_id`, `value`, `unit`, `timestamp`, `source`.
- Unique key pengukuran: perangkat + parameter + timestamp + sumber. Import tidak menimpa data langsung atau data lama.

## Integrasi perangkat

Lihat **[docs/ESP32-API.md](docs/ESP32-API.md)** untuk protokol HTTP, telemetri, antrean perintah, dan ACK.

Firmware CITRA lama masih menggunakan Blynk; **belum langsung kompatibel dengan API ini**. Sensor baru, kalibrasi gaya/sudut, firmware non-blocking, watchdog, dan pengujian robot fisik merupakan tahap integrasi berikutnya. Tidak ada firmware fisik yang dibuat atau diunggah oleh aplikasi ini.

Status perangkat dianggap offline setelah 15 detik tanpa telemetri. Perintah fisik harus diakui firmware dalam 30 detik, atau ditandai gagal. Status offline tidak membuktikan robot sudah berhenti; pemulihan dan penghentian gerakan harus diimplementasikan pada firmware. Proses otomatis simulator tidak dilanjutkan setelah restart backend.

Ilustrasi robot bukan digital twin dan sudut yang ditampilkan merupakan **sudut perintah**, bukan pembacaan encoder. Siklus selesai belum membuktikan objek masuk wadah tanpa verifikasi tambahan. Diagnostik tidak mengukur persentase kesehatan servo atau menyimpulkan stall dari arus gabungan.

Untuk akses ESP32 melalui LAN, konfigurasi `HOST=0.0.0.0` pada `.env`, gunakan IP LAN komputer untuk ESP32, dan izinkan port API pada firewall sesuai kebutuhan jaringan. Antarmuka web lokal tetap diakses melalui alamat localhost. Deployment ke domain publik, HTTPS, origin tambahan, dan pengelolaan akun lanjutan perlu konfigurasi terpisah.

## Pengujian

```powershell
npm test
npm run build
```

Tes integrasi memakai server port 3199 dan database sementara terisolasi; mencakup otorisasi, eksekusi simulator, import/duplikat/statistik, telemetri perangkat, pengiriman ulang perintah, ACK, dan validasi data. Tidak menggantikan uji hardware.

Tes browser opsional menggunakan Microsoft Edge yang terpasang. Jalankan `npm start` di terminal lain, kemudian `npm run test:ui`. Tes browser menggunakan akun awal pada database aplikasi dan meninggalkan riwayat simulasi/perintah pengujian. Screenshot desktop/ponsel dan contoh PDF disimpan di `test-results/`.

## Struktur

```text
src/                  React + TypeScript, UI responsif
server/               Express, SQLite, simulator, API perangkat
tests/                Pengujian API dan integrasi database
docs/                 Kontrak integrasi dan pemetaan ketentuan tugas
public/               Aset statis
data/                 Database dan token lokal (otomatis, diabaikan git)
```

Font Google bersifat opsional; font sistem tetap dipakai bila komputer tidak terhubung internet.
# Update: three control modes

The application pages now use English and provide Manual, PS4 controller, and Autonomous views. The login design is retained. See [Control and sorting architecture](docs/CONTROL-AND-SORTING.md) for the current two-ESP32 plan, blue/red/yellow sorting rules, unknown-box handling, and implementation boundaries.

Manual commands and autonomous behavior work in simulation. PS4 input preview uses the browser Gamepad API and does not move the robot. Physical PS4 mappings await the existing firmware. Destination labels are planning references, not calibrated servo poses. See [ESP32 API](docs/ESP32-API.md) for the extended telemetry contract.
