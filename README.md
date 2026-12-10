# CLARA · IoT Control Room

Website full-stack lokal untuk **Chromatic Load-aware Automated Robotic Assortment**, pengembangan robotic arm CITRA berbasis ESP32 dan PCA9685.

> ## ⚠ Kondisi project (9 Des 2026): WAN, bukan LAN
>
> Aplikasi yang dijelaskan di README ini ditulis untuk **semua di satu LAN** (backend, database,
> ESP32) dengan perangkat polling HTTP. Kondisi aktual: **server di rumah, alat di kampus,
> internet lewat hotspot HP**. Kode belum mengikuti kondisi itu.
>
> Dokumen yang harus dibaca lebih dulu:
>
> - **[docs/RENCANA-ARSITEKTUR.md](docs/RENCANA-ARSITEKTUR.md)** — target: MQTT-over-WSS 443,
>   ESP2 gateway tunggal, ESP-NOW lokal, PostgreSQL, skema tabel, kontrak perintah.
> - **[docs/RENCANA-PERBAIKAN-WEB.md](docs/RENCANA-PERBAIKAN-WEB.md)** — apa yang dipertahankan
>   dari aplikasi ini, apa yang diganti, fase A–F, dan definisi selesai.
>
> README ini tetap akurat sebagai **dokumentasi aplikasi yang berjalan sekarang** (simulator,
> halaman, import/export, laporan). Jangan menambahkan klaim integrasi hardware di sini sebelum
> firmware benar-benar ada.

## Menjalankan

Persyaratan: **Node.js 22.x** (terverifikasi v22.23.2), npm, dan **PostgreSQL 17** (lihat `deploy/db/`).
Database: PostgreSQL lewat paket `pg` — **SQLite sudah dihapus** (Fase A, 9 Des 2026).

```bash
npm install
cd deploy/db && bash setup.sh      # Postgres + role (lihat deploy/db/README.md)
# isi .env di root: DATABASE_URL, MIGRATION_DATABASE_URL, ADMIN_PASSWORD
npm run migrate                    # terapkan skema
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

**Tidak ada password default di kode.** Akun pertama dibuat dari environment:

```bash
cp .env.example .env
# isi minimal satu baris:
ADMIN_PASSWORD=ganti-dengan-password-kuat
npm start
```

Server mencetak `[db] akun awal "admin" dibuat dari environment`. Setelah akun ada,
hapus `ADMIN_PASSWORD` dari `.env` (kalau dibiarkan, server tidak membuat ulang akun yang
sudah ada — tapi lebih aman dihapus). Kalau `.env` kosong dan database belum punya akun,
server mencetak peringatan dan login akan selalu gagal.

Password disimpan sebagai hash bcrypt; sesi memakai cookie HttpOnly `SameSite=Lax`, dan
`Secure` otomatis aktif bila `COOKIE_SECURE=1` atau `NODE_ENV=production`.

> Perubahan Fase D (9 Des 2026): blok kredensial yang dulu dicetak di halaman login sudah
> **dihapus**. Origin allowlist kini dibaca dari `ALLOWED_ORIGINS`, bukan hardcoded.
> Sisa pekerjaan keamanan ada di `docs/RENCANA-FASE-D-AUTENTIKASI.md`.
>
> Perubahan Fase A (9 Des 2026): database pindah ke **PostgreSQL**; SQLite dihapus tanpa
> migrasi data. Detail skema, role, dan tes: `docs/DATABASE.md`.

Tidak ada riwayat buatan untuk mengisi hari-hari sebelumnya. Simulator mulai merekam sejak server dijalankan, setiap dua detik selama sumber simulator dipilih. Proses otomatis menunggu tombol **Mulai otomatis**.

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

Lihat **[docs/ESP32-API.md](docs/ESP32-API.md)** untuk protokol HTTP, telemetri, antrean perintah, dan ACK — **dokumen warisan** (asumsi satu LAN). Kontrak pengganti: **[docs/RENCANA-ARSITEKTUR.md](docs/RENCANA-ARSITEKTUR.md)** §7–§8 (MQTT + state machine).

Firmware CITRA lama masih menggunakan Blynk; **belum langsung kompatibel dengan API ini**. Sensor baru, kalibrasi gaya/sudut, firmware non-blocking, watchdog, dan pengujian robot fisik merupakan tahap integrasi berikutnya. Tidak ada firmware fisik yang dibuat atau diunggah oleh aplikasi ini.

Status perangkat dianggap offline setelah 15 detik tanpa telemetri. Perintah fisik harus diakui firmware dalam 30 detik, atau ditandai gagal. Status offline tidak membuktikan robot sudah berhenti; pemulihan dan penghentian gerakan harus diimplementasikan pada firmware. Proses otomatis simulator tidak dilanjutkan setelah restart backend.

Ilustrasi robot bukan digital twin dan sudut yang ditampilkan merupakan **sudut perintah**, bukan pembacaan encoder. Siklus selesai belum membuktikan objek masuk wadah tanpa verifikasi tambahan. Diagnostik tidak mengukur persentase kesehatan servo atau menyimpulkan stall dari arus gabungan.

> **Catatan 9 Des 2026 — akses perangkat via LAN tidak lagi dipakai.** Instruksi lama
> (`HOST=0.0.0.0`, ESP32 memakai IP LAN komputer) hanya berlaku bila alat dan server satu
> jaringan. Kondisi aktual: server di rumah, alat di kampus → perangkat harus **dial keluar**
> ke `wss://mqtt.<domain>:443`. Deployment domain publik, HTTPS, origin tambahan, dan
> pengelolaan akun lanjutan wajib dikonfigurasi sebelum alat bisa diakses dari kampus
> (lihat `docs/RENCANA-PERBAIKAN-WEB.md` Fase D & F).

## Pengujian

```bash
npm test
npm run build
```

Tes integrasi memakai server port 3199 dan **database Postgres sementara** (`clara_test_<random>`)
yang dibuat dan dihapus per run — database `clara` tidak disentuh. Kalau `TEST_ADMIN_URL` /
`MIGRATION_URL` tidak diisi, tes integrasi dilewati dengan pesan jelas. Lihat `docs/DATABASE.md`.

Tes meliputi mencakup otorisasi, eksekusi simulator, import/duplikat/statistik, telemetri perangkat, pengiriman ulang perintah, ACK, dan validasi data. Tidak menggantikan uji hardware.

Tes browser opsional menggunakan Microsoft Edge yang terpasang. Jalankan `npm start` di terminal lain, kemudian `npm run test:ui`. Tes browser menggunakan akun awal pada database aplikasi dan meninggalkan riwayat simulasi/perintah pengujian. Screenshot desktop/ponsel dan contoh PDF disimpan di `test-results/`.

## Struktur

```text
src/                  React + TypeScript, UI responsif
server/               Express, PostgreSQL (pg), simulator, API perangkat
  db/                 pool, runner migrasi, bootstrap, migrations/*.sql
deploy/db/            Postgres 17 (container, role, backup)
deploy/mqtt/          mosquitto + cloudflared (Fase 0)
tests/                Pengujian API dan integrasi database
docs/                 Kontrak integrasi dan pemetaan ketentuan tugas
public/               Aset statis
data/                 Database dan token lokal (otomatis, diabaikan git)
```

Font Google bersifat opsional; font sistem tetap dipakai bila komputer tidak terhubung internet.
# Update: three control modes

The application pages now use English and provide Manual, PS4 controller, and Autonomous views. The login design is retained. See [Control and sorting architecture](docs/CONTROL-AND-SORTING.md) for the current two-ESP32 plan, blue/red/yellow sorting rules, unknown-box handling, and implementation boundaries.

Manual commands and autonomous behavior work in simulation. PS4 input preview uses the browser Gamepad API and does not move the robot. Physical PS4 mappings await the existing firmware. Destination labels are planning references, not calibrated servo poses. See [ESP32 API](docs/ESP32-API.md) for the extended telemetry contract (legacy HTTP).

## Status dokumen

| Dokumen | Status |
|---|---|
| **[PROGRESS.md](PROGRESS.md)** | **tracker kerja** — centang per fase, log keputusan |
| `docs/RENCANA-ARSITEKTUR.md` | **rencana aktif** — MQTT, PostgreSQL, ESP-NOW, WAN |
| `docs/RENCANA-PERBAIKAN-WEB.md` | **rencana aktif** — fase A–F refactor web |
| `docs/CONTROL-AND-SORTING.md` | aturan sortir & topologi; sudah diperbarui (ESP1/ESP2) |
| `docs/RFID-MQTT.md` | **baru** — alur RFID lewat MQTT, skema, API, cara uji tanpa hardware |
| `docs/ESP32-API.md` | **warisan** HTTP polling; pemetaan ke kontrak MQTT di bagian akhir |
| `docs/KETENTUAN.md` | pemetaan ketentuan UAS |
| `docs/PROGRES-DAN-LANJUTAN.md` | log progres + pekerjaan lanjutan |
