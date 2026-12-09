# PROGRESS — CLARA

Tracker kerja. **Aturan: kotak hanya dicentang kalau buktinya ada.** Kalau ragu, biarkan
kosong dan tulis catatan. Jangan centang karena "sudah ditulis", centang karena "sudah diuji".

Rencana lengkap: [docs/RENCANA-ARSITEKTUR.md](docs/RENCANA-ARSITEKTUR.md) ·
[docs/RENCANA-PERBAIKAN-WEB.md](docs/RENCANA-PERBAIKAN-WEB.md)

Terakhir diperbarui: **9 Desember 2026**

Legenda: `[ ]` belum · `[~]` sedang jalan · `[x]` selesai + terverifikasi · `[!]` terblokir

---

## 0. Ringkasan sekarang

| Area | Status | Catatan |
|---|---|---|
| Dokumen & rencana | `[x]` | arsitektur, perbaikan web, ketentuan, kontrol-sortir direvisi |
| **Fase 0 — spike WAN (mosquitto lokal)** | `[~]` | **broker + auth + ACL + WS lokal TERBUKTI; tunnel CF belum dibuat** |
| Blocker deploy publik (3 hal) | `[ ]` | **belum disentuh** — origin, cookie, kredensial di UI |
| Database (Postgres) | `[ ]` | masih SQLite `node:sqlite` |
| Transport perangkat (MQTT) | `[ ]` | backend belum punya klien MQTT; broker sudah siap |
| Broker + tunnel | `[~]` | mosquitto jalan di 127.0.0.1:1883 + :9001; tunnel belum |
| Firmware ESP1 (station) | `[ ]` | belum ada kode |
| Firmware ESP2 (robot+gateway) | `[ ]` | belum ada kode |
| Web — halaman & fitur | `[x]` | 14 route jalan di atas simulator |
| Web — control page | `[ ]` | masih mode Manual per-joint (teleoperation) |
| Uji WAN dari kampus | `[ ]` | belum pernah |

Angka yang relevan (diukur 9 Des 2026 di farel-server):

- Node **v22.23.2** (README dulu menyebut 24), Docker 29.1.3
- RAM 6.7 GB (available ~3.9 GB), disk sisa **79 GB**
- Tidak ada listener `5432` → Postgres belum pernah dipasang
- Kode: `src/` 2.934 baris TS/TSX (14 route) · `server/` 3 file `.mjs` (25 endpoint `/api/*`)
- Tes: 8 backend (`node --test`) + 2 spec Playwright

---

## 0b. Fase 0 — Spike WAN (MQTT-over-WSS tembus dari luar rumah)

Jalur yang dibuktikan: `ESP2/browser → wss://mqtt.<domain>:443 → cloudflared → mosquitto:9001`.

Sudah selesai di server (9 Des 2026):

- [x] `deploy/mqtt/` dibuat: compose, `mosquitto.conf`, `acl`, `setup.sh`, test
- [x] Kredensial acak untuk `esp2`, `backend`, `tester` → `passwd` (0600, owner 1883) + `.secrets.txt` (0600)
- [x] Mosquitto 2.1.4 jalan: `127.0.0.1:1883` (MQTT) + `127.0.0.1:9001` (WebSocket), keduanya **hanya localhost**
- [x] Password file & ACL permission benar (tanpa warning "world readable")
- [x] `bash test/local-check.sh` → **7/7 lulus**: anon ditolak, auth diterima, round-trip, ACL tolak esp2→backend, kontrol positif backend, port 9001
- [x] WebSocket round-trip nyata lewat `ws://127.0.0.1:9001` (`ws-probe.mjs`): subscribe + publish + terima = OK

Belum selesai (butuh akun Cloudflare):

- [ ] Tunnel `clara-mqtt` dibuat di Zero Trust → Public Hostname `mqtt.farelfirdaus.site` → `HTTP` → `localhost:9001`
- [ ] `clara-cloudflared` jalan, tunnel HEALTHY
- [ ] **Tes dari hotspot HP di luar rumah** → ini bukti final Fase 0
- [ ] Hapus akun `tester` setelah spike lulus

Langkah lengkap: **[deploy/mqtt/README.md](deploy/mqtt/README.md)**

Catatan teknis yang ditemukan saat eksekusi:

- `node:sqlite` tidak relevan di sini, tapi mosquitto 2.1.4 **menolak** `passwd`/`acl` yang
  world-readable. `setup.sh` sudah chown ke uid 1883 + chmod 600.
- ACL pada MQTT 3.1.1 membuang pesan yang ditolak **tanpa error** ke publisher. Verifikasi hanya
  bisa lewat "subscriber sah tidak menerima apa pun" — itu yang dipakai `local-check.sh`.
- Tunnel lo dibuat dari dashboard (token), bukan `cloudflared tunnel login`, karena
  `~/.cloudflared` tidak ada di server ini.

---

## 1. Blocker sebelum domain bisa dibuka ke internet

Tiga hal ini **wajib** beres sebelum ada yang mengakses dari luar. Detail: rencana web Fase D.

- [ ] `ALLOWED_ORIGINS` dibaca dari env, bukan literal di `server/index.mjs:26-30`
      → bukti: POST dari origin asing dapat 403
- [ ] Cookie sesi `secure: true` + `sameSite` sesuai topologi (`index.mjs:75`)
      → bukti: header `Set-Cookie` punya `Secure`
- [ ] Hapus password default dari UI login (`src/main.tsx:484,487`)
      → bukti: `grep -r "ClaraAdmin2026" src/` kosong

Tambahan (bukan blocker tapi cepat):

- [ ] Rate limit `POST /api/commands` (login sudah 15/10 menit)
- [ ] Header keamanan: CSP, `X-Frame-Options`, `Referrer-Policy`

---

## 2. Fase A — Postgres menggantikan SQLite

Bukti selesai: `npm test` lulus, `/dashboard` menampilkan data dari Postgres, `psql` menunjukkan
baris di `sorting_events` + `power_samples`.

- [ ] `docker-compose.yml`: Postgres 17, volume, `shared_buffers 128MB`, RAM 512MB,
      port **tidak** di-publish ke host
- [ ] `server/db/pool.mjs` (`pg.Pool`) + `server/db/migrations/001_init.sql` (DDL 6 tabel)
- [ ] SQL dikumpulkan di `server/db/queries.mjs`, tidak disebar di route
- [ ] Semua `db.prepare(...)` di `server/index.mjs` diganti query `pg`
- [ ] `/api/dashboard`, `/history`, `/cycles`, `/reports` membaca skema baru
- [ ] Simulator menulis lewat jalur yang **sama** dengan collector (bukan bypass)
- [ ] Migrasi data SQLite lama: **tidak dimigrasi** (keputusan), arsip CSV kalau perlu

---

## 3. Fase B — Backend jadi jembatan MQTT

Bukti selesai: `mosquitto_pub` event palsu → masuk DB + tampil di dashboard;
`POST /api/commands` berubah `pending→dispatched→completed` saat ACK palsu dikirim.

- [ ] `server/mqtt/client.mjs`: satu koneksi, reconnect backoff eksponensial, keepalive 30 s
- [ ] `server/mqtt/collector.mjs`: subscribe `clara/+/event|telemetry|status|ack`,
      buffer, flush 1 s / 500 baris, `ON CONFLICT (event_id) DO NOTHING`
- [ ] `server/mqtt/commands.mjs`: `rid` lifecycle, timeout 30 s
- [ ] `POST /api/commands` → INSERT `commands` + publish `clara/esp2/cmd`
- [ ] `GET /api/dashboard` baca state dari **retained** `clara/esp2/status`
- [ ] `/api/health` melaporkan `{db, mqtt, queue}`

---

## 4. Fase C — Halaman Control jujur

Bukti selesai: matikan broker → tombol memberi `failed`/`timeout`, bukan "berhasil".

- [ ] Panel Supervisor: Arm / Start / Pause / Stop / Home / Mode
- [ ] Tombol disable sesuai state (`ARMED`→start, `RUNNING`→pause/stop)
- [ ] Indikator `pending→dispatched→failed` per perintah dari tabel `commands`
- [ ] Joint control dipindah ke mode `calibrate` (perintah inkremental, bukan joystick)
- [ ] Hapus klaim tanpa firmware: PS4 mapping, digital twin, sudut terukur

Butuh keputusan dulu (rencana web §5):

- [ ] Manual joint: hapus total atau pindah ke `calibrate`?
- [ ] PS4/Gamepad: pertahankan sebagai preview atau hapus?
- [ ] Job queue "sortir N objek lalu berhenti": perlu atau tidak?
- [ ] Halaman baru `/runs` (daftar sesi 3–4 jam): tambah atau cukup filter di `/cycles`?

---

## 5. Fase D — Aman untuk domain publik

Lihat bagian 1 (tiga blocker) + item berikut.

- [ ] Hapus `DATABASE_PATH` dari `.env.example`, ganti `DATABASE_URL`/`MQTT_URL`/`ALLOWED_ORIGINS`
      → **sudah ditulis di `.env.example`**, tapi kode belum membacanya
- [ ] Uji ulang login/lockout setelah origin berubah

---

## 6. Fase E — Simulator jadi mode demo yang sah

- [ ] Label "Simulation — not hardware data" di setiap angka simulator (lengkapi Reports + Export)
- [ ] Simulator mengikuti state machine baru (arm/start/pause/stop)
- [x] Fitur inject box (sudah ada, dipertahankan)

---

## 7. Fase F — Deploy

Bukti selesai: buka dari hotspot HP di kampus, login, lihat data, kirim perintah.

- [ ] `npm run build` → `dist/` disajikan Express (**satu origin**, default)
- [ ] cloudflared: `clara.` → `:3001`, `api.` → `:3001`, `mqtt.` → mosquitto WS `:9001`
- [ ] `.nvmrc` pin Node 22.x (kalau build di CI)
- [ ] Kalau pakai Cloudflare Pages: `functions/api/[[path]].js` + Cloudflare Access
- [ ] Uji dari jaringan luar rumah

---

## 8. Firmware — ESP1 (sensor station)

- [ ] Baca 3× TCS34725 (zona 1/2/3) + 3× IR break-beam
- [ ] Klasifikasi warna: biru / merah / kuning / unknown (raw RGB tetap dikirim)
- [ ] Paket ESP-NOW `detection_t` (§9 rencana) + `seq` monoton + CRC16
- [ ] Buffer LittleFS + resend sampai dapat ACK dari ESP2
- [ ] Dedupe paket `seq` yang sudah pernah terkirim
- [ ] Re-handshake saat channel WiFi berubah (hotspot HP reconnect)

## 9. Firmware — ESP2 (robot + gateway)

- [ ] PCA9685 → 6 servo (kanal 0,2,4,6,8,10)
- [ ] INA226 → V / I / P @ 1 Hz (default)
- [ ] MQTT-over-WebSocket client (`PubSubClient` **tidak bisa** WS)
- [ ] State machine `BOOT→IDLE→ARMED→RUNNING⇄PAUSED→FAULT`
- [ ] Retained `clara/esp2/status` + LWT `offline`
- [ ] ACK perintah `rid` + dedupe `rid`
- [ ] Buffer offline LittleFS + resend
- [ ] NTP sync
- [ ] **Watchdog 5 s** → motor berhenti di posisi aman
- [ ] **Tombol e-stop fisik** (NC → relay catu daya motor) — hardware, bukan software

---

## 10. Uji & bukti untuk laporan

- [ ] Sesi WAN **2–4 jam dari kampus** (bukan dari rumah), log run lengkap
- [ ] Uji cabut internet 30 s: alat tetap memilah; data tertunda masuk tanpa duplikat
- [ ] Satu baris `runs` dengan `total_ok`, `total_fail`, `energy_wh` cocok dengan hitungan manual
- [ ] `npm test` + `npm run build` lulus (8 tes backend + 2 spec browser, tanpa menghapus tes)
- [ ] Video demo fisik
- [ ] Laporan akhir

---

## 11. Log keputusan

| Tanggal | Keputusan | Alasan singkat |
|---|---|---|
| 9 Des 2026 | MQTT-over-WSS 443, bukan 1883 | CF Tunnel gratis tidak proxy TCP arbitrer; firewall kampus blokir 1883 |
| 9 Des 2026 | ESP2 gateway tunggal | 2 sesi TLS di ESP32 mepet RAM; 2 reconnect loop = 2 titik gagal |
| 9 Des 2026 | PostgreSQL | writer contention SQLite + kebutuhan query laporan |
| 9 Des 2026 | Satu origin (Express + cloudflared) | nol CORS, nol masalah cookie |
| 9 Des 2026 | Teleoperation realtime tidak dibuat | WAN 100–300 ms + jitter |
| 9 Des 2026 | Data SQLite lama tidak dimigrasi | isinya simulasi, tidak ada nilai |
| 9 Des 2026 | Penomoran ESP1=station, ESP2=robot | dokumen lama terbalik, sumber salah tafsir |

Masih terbuka: rate INA (1 vs 10 Hz) · domain (`farelfirdaus.site` vs terpisah) ·
4 pertanyaan Fase C di §4.

---

## 12. Cara memperbarui file ini

1. Centang hanya kalau bukti di kolom/paragraf "bukti selesai" sudah dijalankan.
2. Kalau setengah jalan, pakai `[~]` dan tulis satu baris catatan di bawahnya.
3. Kalau terblokir (butuh hardware, keputusan orang lain, dsb), pakai `[!]` + alasan.
4. Perbarui tanggal di header.
5. Commit dengan pesan `progress: <fase> <ringkas>`, misal `progress: fase A postgres jalan`.
