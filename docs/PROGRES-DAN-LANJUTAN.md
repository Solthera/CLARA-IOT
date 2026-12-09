# Catatan progres dan lanjutan CLARA

Dokumen ini disiapkan atas permintaan pengguna setelah proses pengembangan terhenti karena batas penggunaan model. Baca dokumen ini sebelum melanjutkan; jangan menganggap semua ide sudah diterapkan atau telah diuji dengan hardware.

## Pembaruan 9 Desember 2026 — kondisi WAN, keputusan arsitektur, rencana perbaikan

Tidak ada kode aplikasi yang diubah pada pembaruan ini; hanya dokumen.

- **Kondisi lapangan berubah.** Server di rumah (farel-server), alat di kampus, internet kampus
  lewat hotspot HP. Semua asumsi lama ("satu LAN", "ESP polling HTTP ke backend") tidak berlaku:
  server di belakang CGNAT, ESP tidak punya IP publik, dan inbound HTTP mustahil dua arah.
- **Keputusan arsitektur:** MQTT-over-WebSocket di port 443 lewat cloudflared (bukan 1883),
  ESP2 sebagai satu-satunya uplink MQTT, ESP1 bicara ESP-NOW, PostgreSQL (bukan SQLite),
  e-stop fisik + watchdog firmware, teleoperation realtime **tidak** dibuat.
- **Rencana lengkap:** [RENCANA-ARSITEKTUR.md](RENCANA-ARSITEKTUR.md) — topologi, skema
  Postgres (DDL), kontrak MQTT + ACL, state machine, struct ESP-NOW, risiko lapangan,
  urutan kerja 6 fase.
- **Rencana perbaikan web:** [RENCANA-PERBAIKAN-WEB.md](RENCANA-PERBAIKAN-WEB.md) — inventaris
  kode yang ada (14 route, 25 endpoint, 2.934 baris TS), apa yang dipertahankan, fase A–F
  beserta bukti selesai, definisi selesai untuk laporan.
- **Audit kode — tiga hal menghalangi deploy publik:**
  1. origin allowlist hardcoded di `server/index.mjs:26-30` → POST dari domain publik 403;
  2. cookie sesi `sameSite:'strict'` tanpa `secure` (`server/index.mjs:75`) → sesi tidak jalan
     lintas origin / di HTTPS;
  3. password default admin **ditampilkan di UI login** (`src/main.tsx:484,487`) → kredensial publik.
- **Penomoran ESP diseragamkan** di semua dokumen: **ESP1 = sensor station**, **ESP2 = robot +
  gateway**. Dokumen lama memakai "ESP32 · 02 = station", "ESP32 · 01 = robot" (terbalik).
- **Hosting:** Cloudflare Pages / Vercel hanya statis. Default tetap **satu origin** (Express
  menyajikan `dist/`) karena menghilangkan masalah CORS dan cookie sepenuhnya. Pages hanya
  dipakai kalau memang diwajibkan, dan harus lewat proxy Function.
- **Database:** PostgreSQL dipilih meski SQLite cukup secara volume, alasan utamanya writer
  contention (`node:sqlite` menyerialkan; batch insert + polling dashboard → `SQLITE_BUSY`)
  dan kebutuhan query laporan. Data simulasi lama tidak dimigrasi.
- **Terverifikasi di server:** Node v22.23.2 (README menyebut 24 — perlu dikoreksi),
  Docker 29.1.3, RAM 6.7 GB (available ~3.9 GB), disk sisa 79 GB, tidak ada listener 5432.
  `node:sqlite` berjalan tanpa flag di v22.23.2, dengan `ExperimentalWarning`.
- SuiteCRM/mariadb container lama dihapus (instalasi kosong, 0 account/contact/lead); config
  diarsipkan ke `~/backups/suitecrm-20261209/`.

## Pembaruan 29 November 2026 — minimalist workspace

- Workspace: empat kartu aplikasi, identitas project satu baris, ringkasan robot + tiga parameter monitoring, dan tautan indikator peringatan. Panel profil serta ringkasan statistik berulang dihapus. Akun tersedia lewat nama pengguna di header.
- PDF ketentuan UAS dibaca ulang: main dashboard wajib mempertahankan informasi umum, status, ringkasan monitoring, indikator peringatan, dan akses sub-dashboard. Ringkasan kecil di portal memenuhi struktur tersebut tanpa menambah banyak panel.
- Overview: kondisi robot, pickup, tiga metrik siklus, tautan sensor/hasil, dan Device connections yang dapat dibuka. Detail sensor dan hasil ada di halaman khusus.
- Autonomous: peta + Start/Stop menjadi fokus; Destination plan dan Test a simulated box tertutup pada awal. PS4: preview utama, Connection & mapping dapat dibuka. Batas integrasi dan pesan pending tetap jelas; warning operasional tetap terlihat.
- Sensor overview: empat ringkasan inti. Kanal RGB dan rincian kelistrikan lengkap tersedia lewat Readings & history; navigasi tab yang menduplikasi sidebar dihapus.
- Komponen disclosure native/keyboard di `src/disclosure.tsx`. Layout dan ukuran teks dirapikan di `src/interface.css`, hanya untuk workspace aplikasi.
- Fitur UAS tetap tersedia: tiga mode, monitoring, statistik/periode, backend SQLite, Excel template/import/validasi, CSV export, PDF, riwayat command dan role permissions.
- Build, 8 tes backend, dan 6 tes browser lolos setelah perombakan; browser memeriksa 68 kombinasi rute/tema/viewport serta disclosure keyboard, tooltip sentuh, kontrol admin, viewer, dan PDF. Finalisasi ringkasan portal diperiksa ulang melalui build dan suite browser.
- Pada sesi ini port 3001/5173 awalnya tidak aktif. Server produksi lokal dimulai dengan `npm start` (port 3001).

## Pembaruan 28 November 2026 — tiga mode dan UI Inggris

Permintaan terbaru menggantikan keputusan lama tentang bahasa/arsitektur:

- Pertahankan desain login; halaman aplikasi memakai English, hilangkan subtitle dekoratif dan istilah seperti absensi. Box detection = sensor keberadaan kotak, bukan absensi.
- Tiga mode: **Manual**, **PS4 controller**, **Autonomous**. Tab pilihan hanya membuka tampilan; tombol Activate mengubah mode melalui API. Backend memvalidasi mode dan hak akses.
- Rencana dua ESP32: ESP32 · 02 di titik pickup tetap membaca warna/deteksi kotak, mengirim via ESP-NOW ke ESP32 · 01 pada robot. Robot menggerakkan PCA9685 dan menjadi gateway HTTP website.
- Warna normal **Blue / Red / Yellow**. Green / Black / Unknown tidak masuk tray normal. Policy awal hold sebelum pickup; opsi reject tray tersedia di simulasi. Tujuan yellow belum ditentukan pengguna.
- Overview dan kontrol baru berada di `src/robot.tsx`, styling `src/robot.css`. Riwayat/notifikasi/akun dirapikan di `src/features.tsx`. Komponen Overview/Controls lama di main.tsx tidak dipakai route lagi dan bisa dihapus pada refactor berikutnya.
- `src/words.ts` menerjemahkan kategori/phase lama untuk display; data historis tidak diubah. Migrasi non-destruktif menambahkan `cycles.disposition` dengan default sorted. Hasil baru bisa sorted/rejected; held box tidak dicatat sebagai completed cycle.
- `sorting-plan` disimpan di tabel settings. Label tujuan adalah referensi layout, bukan pose robot. Policy berlaku pada simulator; belum dikirim ke firmware fisik.
- PS4 UI: diagram controller dan browser Gamepad API preview; tidak mengirim gerakan robot. Mapping firmware tetap Unassigned menunggu `.ino`. Mode gamepad perangkat memerlukan `links.gamepadSupported`; status Bluetooth/ESP-NOW/station optional dari telemetri, tidak ditebak.
- Detail kontrak dan keputusan: `docs/CONTROL-AND-SORTING.md`, `docs/ESP32-API.md`.
- Verifikasi: 8 tes backend lulus; 6 tes browser lulus, termasuk 68 kombinasi rute/tema/lebar (17 rute × 2 tema × 390/1440 px), tanpa overflow. Build berhasil. Screenshot `test-results/clara-*light.png`, `clara-overview-dark.png`, `clara-overview-mobile.png`; PDF `test-results/clara-report.pdf`.
- Server dev pengguna ditemukan berjalan (`node --watch server/index.mjs` + Vite); tidak dihentikan. Build tersedia lewat port 3001 dan dev lewat 5173.

## Keputusan pengguna sebelumnya

- Portal seperti pola SSO Itenas: login sekali, empat kartu aplikasi, sidebar terpisah per modul, satu alamat utama sesuai PDF.
- Rapikan seluruh UI: ikon + nama pada kartu, penjelasan saat hover/fokus, akses informasi pada ponsel, kurangi slogan dan label kecil berulang.
- Fitur yang dipilih: tema terang/gelap, notifikasi gangguan, pengaturan akun, ringkasan hasil pemilahan.
- Profil anggota kelompok tidak dipilih. Jangan menyalin identitas pribadi dari screenshot referensi.
- Robot CITRA masih berfungsi, sensor tambahan CLARA belum dibeli. Data saat ini simulasi, bukan uji fisik.

## Yang sudah tersedia

- React/TypeScript + Express + SQLite; database persisten `data/clara.sqlite`.
- Portal `/dashboard`, Operasi Robot, Monitoring Sensor, Data & Laporan, Pengaturan Sistem.
- Simulator, kontrol enam kanal, monitoring, historis 1/3/7/14/30 hari, statistik, CSV, template/import XLSX dengan validasi dan deduplikasi, laporan PDF melalui dialog cetak.
- Sesi cookie HttpOnly, admin/pengamat, pembatasan akses API, sesi lintas tab dan logout bersama. Ini sesi terpusat satu aplikasi, bukan federasi OAuth/OIDC lintas domain.
- Tema browser tersimpan; portal ringkas dan tooltip. Tombol info sentuh menjadi saudara tautan, bukan tombol di dalam tautan.
- `/account`: ganti nama tampilan dan password dengan verifikasi password lama; sesi akun dibatalkan setelah password diubah. Kolom display_name dimigrasikan tanpa menghapus data lama.
- `/notifications`: warning/error, status dibaca per pengguna, tandai semua dibaca. Offline terdeteksi setelah ESP32 sebelumnya pernah terhubung dan tidak mengirim telemetri selama 15 detik.
- `/cycles`: filter sumber, periode, warna, status; total/selesai/gagal/durasi rata-rata; pagination 25 baris.

## Masalah interupsi yang sudah diperbaiki

1. Server lama berhenti saat harness restart; server aplikasi dijalankan kembali.
2. Portal ponsel melebar (390 px menjadi 425 px). Tooltip pseudo-element menjadi penyebab overflow; diganti tooltip DOM dengan lebar mengikuti kartu dan grid `minmax(0,1fr)`.
3. Markup tombol info bersarang di link diperbaiki menjadi elemen terpisah.
4. Pengujian tooltip disesuaikan dengan DOM baru. Tes pencarian/navigasi portal kembali lolos.

## Hasil verifikasi pada sesi lanjutan

- `npm run build`: berhasil.
- Empat tes browser utama: lulus setelah perbaikan tooltip/overflow (tema, fitur baru, portal dan sesi lintas tab, kontrol robot, PDF, hak pengamat).
- Enam tes backend dijalankan kembali pada sesi lanjutan dan semuanya lulus. Tes memakai database sementara pada port 3199.
- Satu tes tambahan perangkat sentuh di `tests/browser/refinements.spec.ts` lulus: info dapat dibuka/ditutup tanpa navigasi atau overflow, kemudian kartu dapat membuka aplikasi. Total lima skenario browser terverifikasi (empat tes utama + satu tes sentuh terpisah).
- Screenshot portal terang: `test-results/clara-clean-light.png` (dihasilkan tes, bisa terhapus saat run berikutnya).
- Tes browser memakai database aplikasi dan akun default, sehingga catatan siklus/perintah simulator pengujian akan muncul. Jangan menghapus database pengguna untuk mereset tes.

## Pembaruan tampilan — 27 November 2026

- Portal, login, navigasi modul, formulir, tabel, dan ringkasan menggunakan tipografi sistem serta warna permukaan/teks bersama di `src/interface.css`.
- Kartu portal tetap ikon + nama. Label workspace, slogan, nomor dekoratif laporan, metadata sesi berulang, serta dekorasi tersembunyi utama telah dihapus dari JSX. Halaman operasi kini bernama “Ringkasan Operasi”, tombol login “Masuk”.
- `src/refinements.css` dirapikan menjadi layout fitur dan perilaku tooltip; aturan tema dan tooltip pseudo-element lama telah dibuang. CSS dasar `styles.css`/`portal.css` masih menyimpan beberapa selector lama untuk pembersihan bertahap.
- Tooltip mendukung Escape, hover/fokus, dan tombol info sentuh. Perbaikan specificity CSS menjaga tooltip sentuh tetap tampil ketika dibuka.
- Tema diterapkan sebelum React dimuat untuk mencegah kilatan warna saat reload; perubahan warna tema langsung, tanpa transisi yang menghasilkan screenshot kartu setengah gelap.
- Grafik memakai token tema untuk grid, label sumbu, tooltip, dan warna garis default. Font Google eksternal tidak diperlukan lagi.
- Verifikasi terakhir: build berhasil; **5 tes browser lulus**. Audit tambahan 15 rute × 2 tema × 2 lebar layar (390/1440 px) tidak menemukan overflow horizontal. Escape menutup tooltip. Kartu tema terang terverifikasi putih dengan teks gelap.
- Screenshot akhir portal terang: `test-results/clara-final-light.png`. Tes juga menghasilkan screenshot operasi desktop/ponsel dan laporan PDF. Backend tidak diubah pada pembaruan ini.
- Server lokal dijalankan pada `http://127.0.0.1:3001/dashboard` saat verifikasi; cek proses lagi pada sesi berikutnya.

## Pekerjaan lanjutan yang masih relevan

### Kualitas implementasi UI

- Selector dekoratif yang sudah tidak dipakai masih ada di CSS dasar `styles.css` dan `portal.css`; konsolidasi lanjutan bisa dilakukan bertahap. `interface.css` menjadi sumber token dan treatment visual bersama.
- Warna ilustrasi robot dan beberapa grafik khusus masih hard-coded; audit overflow kedua tema sudah dilakukan, tetapi bukan audit kontras formal seluruh elemen.
- Nama tampilan dipakai pada profil/sapaan portal; header/sidebar dan log menggunakan username. Bila ingin konsisten, buat shared account context untuk display_name tanpa mengubah identitas audit.
- Tooltip Escape untuk hover/fokus sudah diperbaiki dan diperiksa. Nama modul dan navigasi utama kini menggunakan bahasa Indonesia.
- Subhalaman sensor masih menyematkan judul Historis & Analitik dari komponen bersama; hierarki judul dapat disederhanakan lebih lanjut.

### Notifikasi dan akun

- Notifikasi tersedia melalui Pengaturan Sistem → Notifikasi; belum ada badge jumlah unread global pada header/portal, push, email, atau buzzer fisik.
- Endpoint daftar notifikasi menampilkan 100 warning/error terbaru; count unread menghitung seluruhnya. Tambahkan pagination jika riwayat panjang.
- Sensor belum memiliki threshold alarm gaya/arus yang terkalibrasi; jangan menciptakan batas fisik tanpa spesifikasi hardware.
- Penggantian password memverifikasi password lama dan mengakhiri sesi; rate limit khusus endpoint penggantian password belum ditambahkan.
- Akun hanya admin/pengamat bawaan; belum ada manajemen banyak akun/reset password admin. Password default di petunjuk login hanya untuk pengembangan lokal.

### Data dan hardware

- Firmware CITRA Blynk belum diubah menjadi firmware API CLARA. Lihat `docs/ESP32-API.md`.
- ID siklus perangkat untuk deduplikasi retry belum tersedia. Pengiriman ulang `/api/device/cycles` dapat menggandakan catatan; tambahkan event ID sebelum integrasi retry firmware.
- Diagnostik simulator hanya pengakuan perintah; bukan bukti servo sehat. INA226 bersama tidak menentukan servo macet secara pasti.
- Sudut adalah sudut perintah; ilustrasi bukan digital twin. Gaya N memerlukan kalibrasi, bukan berat objek.
- Semua batas mekanis, watchdog, catu daya, protokol stop, dan respons kegagalan harus diuji pada ESP32 dan robot.
- Proposal, laporan akhir, video demo fisik, dan deployment publik belum dikerjakan.

## Menjalankan kembali

```powershell
npm run build
npm start
```

Alamat: `http://127.0.0.1:3001/dashboard`. **Tidak ada password default lagi** (Fase D-3): set `ADMIN_PASSWORD` di `.env` sekali untuk membuat akun awal, lalu hapus variabelnya. Jangan jalankan dua server pada port 3001.

```powershell
npm test
npm run test:ui
```

Tes UI memerlukan server port 3001 dan Microsoft Edge. Baca file serta periksa proses aktif dahulu setelah pergantian model/harness; jangan mengasumsikan server masih hidup.
