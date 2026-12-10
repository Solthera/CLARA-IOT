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
| **Fase 0 — spike WAN** | `[x]` | **LULUS**: wss lewat CF Tunnel tembus dari server, browser, dan jaringan luar |
| Blocker deploy publik (3 hal) | `[x]` | **SELESAI 9 Des** — origin env, cookie Lax+Secure, kredensial dihapus |
| Database (Postgres) | `[x]` | **SELESAI** — Postgres 17, SQLite dihapus, tes 8/8 |
| Transport perangkat (MQTT) | `[~]` | klien MQTT + collector RFID jalan; telemetri ESP2 belum |
| RFID (kartu, log tap, ACL) | `[x]` | **SELESAI 10 Des** — 16 tes unit, 7/7 tes ACL, dedupe terbukti |
| Halaman /rfid (UI kelola) | `[x]` | **SELESAI 10 Des** — form daftar, enable/disable, hapus, log tap |
| Broker + tunnel | `[x]` | mosquitto :1883+:9001 (localhost) + `wss://mqtt.farelfirdaus.site` + `https://clara.farelfirdaus.site` |
| Firmware ESP1 (station) | `[~]` | **kode selesai + KOMPILASI LULUS** (84% flash, 15% RAM); pin disesuaikan untuk ESP32 WROOM, belum diuji di board |
| Firmware ESP2 (robot+gateway) | `[ ]` | belum ada kode |
| Web — halaman & fitur | `[x]` | 14 route jalan di atas Postgres, live di clara.farelfirdaus.site |
| Web — control page | `[ ]` | masih mode Manual per-joint (teleoperation) |
| Uji WAN dari kampus | `[x]` | **LULUS 9 Des 18:58** — wss dari luar rumah, auth+SUBACK OK |

Angka yang relevan (diukur 9 Des 2026 di farel-server):

- Node **v22.23.2** (README dulu menyebut 24), Docker 29.1.3
- RAM 6.7 GB (available ~3.9 GB), disk sisa **79 GB**
- Tidak ada listener `5432` → Postgres belum pernah dipasang
- Kode: `src/` 2.934 baris TS/TSX (14 route) · `server/` 3 file `.mjs` (25 endpoint `/api/*`)
- Tes: 8 backend (`node --test`) + 2 spec Playwright

---

## 0b. Fase 0 — Spike WAN (MQTT-over-WSS tembus dari luar rumah) — LULUS

Jalur yang dibuktikan: `ESP2/browser → wss://mqtt.farelfirdaus.site:443 → cloudflared → mosquitto:9001`.

Sudah selesai (9 Des 2026):

- [x] `deploy/mqtt/`: compose (mosquitto + cloudflared), `mosquitto.conf`, `acl`, `setup.sh`,
      `remove-tester.sh`, empat alat tes
- [x] Kredensial acak `esp2` + `backend` → `passwd` (0600, uid 1883) + `.secrets.txt` (0600)
- [x] Mosquitto 2.1.4: `127.0.0.1:1883` (MQTT) + `127.0.0.1:9001` (WebSocket), **hanya localhost**
- [x] Tunnel `clara-mqtt` → `mqtt.farelfirdaus.site`, Service Type **HTTP** → `localhost:9001`
- [x] `clara-cloudflared` jalan, 4 connector terdaftar (sin08/sin14/sin21/sin24)
- [x] `local-check.sh` → **8/8 lulus** (anon ditolak, auth, round-trip, ACL dua arah, WS port)
- [x] WS handshake: origin `10/10 → 101`, lewat domain `10/10 → 101`
- [x] `ws-probe.mjs` lewat wss → **6/6 round-trip OK**
- [x] Dua arah: publish dari wss → subscriber rumah, **latensi 184 ms**
- [x] Browser sungguhan (mqtt.js) lewat wss → **round-trip OK**
- [x] `wan-verify.mjs` dengan akun produksi: esp2→backend, backend→esp2 (cmd), ACL tolak esp2→backend — **semua OK**
- [x] Akun `tester` dihapus (`remove-tester.sh`), sisa akun: `esp2`, `backend`

Masih belum:

- [x] **Uji lapangan dari luar rumah — BERHASIL (9 Des 2026, 18:58 WIB).**
      Log klien: `connect wss://mqtt.farelfirdaus.site sebagai esp2` →
      `CONNECTED (protokol: mqtt)` → `subscribe "clara/#" qos 1 → OK`.
      Artinya TLS + WebSocket upgrade + AUTH + SUBACK semuanya tembus dari jaringan luar.

      **Catatan penting (jangan salah tafsir):** `subscribe clara/# → OK` **bukan** bukti
      esp2 bisa membaca semua topik. Mosquitto mengembalikan SUBACK sukses karena sebagian
      wildcard diizinkan (`clara/esp2/cmd`), lalu **menyaring pesan per topik saat dikirim**.
      Dibuktikan langsung: esp2 subscribe `clara/#`, lalu backend publish ke dua topik —
      hanya `clara/esp2/cmd` yang diterima, `clara/esp2/event` tidak. ACL bekerja.
      Untuk membuktikan jalur naik (esp2→backend), lihat `wan-verify.mjs` (sudah lulus).
- [x] `clara.farelfirdaus.site` **LIVE** (9 Des) — login, kontrol, data ke Postgres terverifikasi
- [ ] `api.` tidak dibuat: keputusan satu origin, jadi tidak perlu

Langkah: **[deploy/mqtt/README.md](deploy/mqtt/README.md)**

### Empat jebakan yang ditemukan (jangan terulang)

1. **Connector duplikat = 502 intermiten.** Dua proses cloudflared dengan token yang sama
   (satu dibuat manual saat ambil token di dashboard) membuat Cloudflare membagi request;
   sebagian jatuh ke connector tanpa origin → 502. **Satu tunnel = satu connector.**
2. **`Sec-WebSocket-Protocol: mqtt` wajib.** Tanpa header itu mosquitto menutup koneksi tanpa
   respons (`Empty reply from server`). `mqtt.js` mengirimnya otomatis, `curl` manual tidak.
3. **mosquitto 2.1.4 menolak `passwd`/`acl` world-readable.** Perlu `chown 1883:1883` + `chmod 600`.
   File `acl` sumber tetap milik host (untuk commit); container memakai `acl.runtime`.
4. **ACL yang menolak publish tidak memberi error ke publisher** (MQTT 3.1.1 membuang diam-diam).
   Verifikasi hanya lewat "subscriber sah tidak menerima apa pun" + kontrol positif.
5. **Celah ACL backend** — awalnya `backend` hanya punya `write clara/backend/health` tanpa
   `read`, jadi tidak bisa berlangganan topik health-nya sendiri. Ketahuan justru dari tes
   **kontrol positif**; tes negatif saja akan selalu "lulus". Sudah ditambah `topic read`.

---

## 1. Blocker sebelum domain bisa dibuka ke internet

Tiga hal ini **wajib** beres sebelum ada yang mengakses dari luar. Detail: rencana web Fase D.

- [x] **D-1** `ALLOWED_ORIGINS` dibaca dari env (`server/index.mjs`), fallback localhost
      → bukti: POST `Origin: https://evil.example` → **403**; origin resmi → 401 (lolos)
- [x] **D-2** Cookie `sameSite: 'lax'` + `secure` kondisional (`COOKIE_SECURE=1` / `NODE_ENV=production`)
      → bukti terukur: prod `hasSecure=true`, dev `hasSecure=false`, `HttpOnly=true`, `SameSite=Lax`
- [x] **D-3** Password default dihapus dari UI **dan** dari seed kode
      → `src/main.tsx` blok kredensial dihapus; `server/db.mjs` hanya seed dari env;
      `grep -r "ClaraAdmin2026" src/ server/` kosong
      → bukti: DB kosong + tanpa env → server cetak peringatan, login 401
- [x] **D-7 (sebagian)** header `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`
      (CSP belum — perlu daftar sumber skrip/font dulu)
- [x] `npm run build` lulus (2010 modul, 12,3 s); `npm test` **8/8 lulus**;
      `demo-credentials` dibersihkan dari `interface.css` + `styles.css`

Tambahan (bukan blocker tapi cepat):

- [ ] Rate limit `POST /api/commands` (login sudah 15/10 menit di memori; pindah ke DB di Fase A)
- [ ] Header `Content-Security-Policy` (menunggu daftar sumber skrip/font yang sah)

---

## 2. Fase A — Postgres menggantikan SQLite — SELESAI (9 Des 2026)

Keputusan: **tanpa migrasi data** (isinya dummy), SQLite dihapus total.

Sudah selesai & terverifikasi:

- [x] `deploy/db/`: Postgres 17-alpine, `127.0.0.1:5432` saja, tuning untuk server 6,7 GB
      (max_connections 40, shared_buffers 256MB), bind mount, backup + restore teruji
- [x] Tiga role terpisah, TERBUKTI: `clara_owner` (DDL), `clara_app` (DML, ditolak CREATE/DROP),
      `clara_test` (CREATEDB untuk tes, NOINHERIT)
- [x] `server/db/pool.mjs` + parser BIGINT→Number (temuan: id jadi string tanpa ini)
- [x] `server/db/migrate.mjs` idempoten + tabel `schema_migrations`
- [x] Migrasi: `001_init` (8 tabel), `002_login_attempts`, `003_grants`
- [x] `server/db/bootstrap.mjs` untuk database baru (init hanya jalan sekali)
- [x] 52 `db.prepare` → query `pg`; semua handler async; `date_bin` untuk bucket;
      `count(*) FILTER` untuk statistik
- [x] `server/db.mjs` (SQLite) **dihapus**; `node:sqlite` tidak dipakai lagi
- [x] Rate limit login pindah ke tabel `login_attempts` (restart tidak mereset)
- [x] Tes: database sementara `clara_test_<random>` per run, dibuat + di-drop otomatis;
      SKIP dengan pesan jelas kalau URL tidak diisi
- [x] **`npm test` 8/8 lulus di Postgres**; `npm run build` lulus
- [x] Verifikasi runtime: siklus simulator nyata tercatat (5 siklus, avg 12,0 s),
      export CSV, history bucket, notifications, account — semua 200

Belum (sengaja ditunda): normalisasi `measurements` → `runs`/`zone_readings`/`power_samples`.
Alasannya: itu mengubah kontrak API dan frontend; jangan digabung dengan penggantian database.

---

## 3. Fase B — Backend jadi jembatan MQTT

Bukti selesai: `mosquitto_pub` event palsu → masuk DB + tampil di dashboard;
`POST /api/commands` berubah `pending→dispatched→completed` saat ACK palsu dikirim.

- [x] `server/mqtt/client.mjs`: satu koneksi, reconnect backoff eksponensial, keepalive 30 s
- [ ] `server/mqtt/collector.mjs`: subscribe `clara/+/event|telemetry|status|ack`,
      buffer, flush 1 s / 500 baris, `ON CONFLICT (event_id) DO NOTHING`
      → **belum dibuat**. Telemetri ESP1 & RFID sudah punya collector sendiri
      (`station.mjs`, `rfid.mjs`). Yang belum: event/siklus ESP2 dan buffering.
- [x] `server/mqtt/commands.mjs`: lifecycle `pending→dispatched→completed|failed`,
      ACK dari `clara/esp2/ack`, validasi status perangkat, idempoten
      → timeout 30 s tetap ditangani `tick()` di `server/index.mjs`
- [x] `POST /api/commands` → INSERT `commands` + publish `clara/esp2/cmd`
      (migrasi 006: kolom `transport`; tanpa itu perintah terkirim dua kali)
- [x] `server/mqtt/rfid.mjs`: collector tap RFID + balasan `clara/esp1/rfid/result`
- [x] Tabel `rfid_cards` + `rfid_taps` (migrasi 004), dedupe `(device_id, rid)`
- [x] Endpoint `/api/rfid/cards` (GET/POST/PATCH/DELETE) + `/api/rfid/taps`
- [x] User broker `esp1` + ACL (7/7 tes isolasi lulus)
- [x] `/api/health` melaporkan `{ok, database, mqtt, queue}`
- [x] `GET /api/dashboard` memakai state dari retained `clara/esp2/status`
      → `handleStatus()` mengisi `states.device` (mode/running/phase/angles/lastSeen)

Bukti terakhir (10 Des): `deploy/mqtt/test/command-e2e.mjs` **16/16 lulus**
dengan `mosquitto_sub`/`mosquitto_pub` berperan sebagai ESP2 — perintah terbukti
keluar ke `clara/esp2/cmd` dengan id & payload yang cocok, ACK menutup lifecycle,
ACK ganda idempoten, perintah kedua ditolak 409 selama yang pertama menggantung.
`npm test` **59/59**.

Belum bisa dibuktikan tanpa hardware: apakah ESP2 nyata benar-benar mengeksekusi
perintah yang diterimanya. Jalur sampai ke broker sudah terbukti; eksekusi di
sisi robot belum.

---

## 4. Fase C — Halaman Control jujur

Bukti selesai: matikan broker → tombol memberi `failed`/`timeout`, bukan "berhasil".

- [ ] Panel Supervisor: Arm / Start / Pause / Stop / Home / Mode
      → **Arm / Pause / Home TIDAK dikerjakan**. Backend hanya mengenal
      `start | stop | mode | servo | diagnostic` (lihat `validateCommand`).
      Menambah tombol untuk perintah yang tidak ada di domain berarti
      membuat klaim baru tanpa firmware — persis yang ingin dihapus Fase C.
      Yang ada sekarang: Start, Stop, dan pemilihan Mode.
- [x] Tombol disable sesuai state — Stop terpisah dari penjagaan antrean
      (lihat catatan keselamatan di bawah)
- [x] Indikator `pending→dispatched→failed` per perintah dari tabel `commands`
      → `src/command-lifecycle.tsx`: tahap + transport (MQTT/HTTP) + hitung
      mundur 30 detik. Status `superseded` ditampilkan apa adanya, bukan
      dilipat jadi "failed"
- [ ] Joint control dipindah ke mode `calibrate` (perintah inkremental, bukan joystick)
      → **belum**. Butuh mode `calibrate` di domain + firmware. Joint control
      sekarang tetap di mode `manual` dengan label jujur ("Displayed angles are
      commands, not measured positions").
- [x] Hapus klaim tanpa firmware: PS4 mapping, digital twin, sudut terukur
      → `function Controls` (157 baris, versi lama) dihapus; label yang
      tersisa sudah menyatakan "Firmware mapping pending" dan "angles are
      commands, not measured positions"

### Keselamatan: Stop tidak boleh terkunci

Ditemukan saat mengerjakan Fase C. `POST /api/commands` menolak SEMUA perintah
selama ada yang menggantung — termasuk `stop`. Kalau ESP2 tidak pernah mengirim
ACK, tombol Stop mati 30 detik (sampai timeout) justru saat robot bergerak.
Penjagaan antrean itu untuk mencegah perintah bertabrakan, bukan mencegah
berhenti. Sekarang `stop` selalu diterima, dan perintah yang tertimpa ditandai
`superseded` — bukan `failed`, karena ia tidak gagal melainkan digantikan.
Diuji `deploy/mqtt/test/stop-safety.mjs` (8/8).

Butuh keputusan dulu (rencana web §5):

- [ ] Manual joint: hapus total atau pindah ke `calibrate`?
- [ ] PS4/Gamepad: pertahankan sebagai preview atau hapus?
- [ ] Job queue "sortir N objek lalu berhenti": perlu atau tidak?
- [ ] Halaman baru `/runs` (daftar sesi 3–4 jam): tambah atau cukup filter di `/cycles`?

---

## 5. Fase D — Aman untuk domain publik

Lihat bagian 1 (tiga blocker) + item berikut.

- [x] `.env.example` memakai `DATABASE_URL`/`MIGRATION_DATABASE_URL`; `DATABASE_PATH` sudah hilang
      → **sudah ditulis di `.env.example`**, tapi kode belum membacanya
- [x] Uji login/lockout + origin setelah domain aktif (8/8 tes lulus, Origin asing 403)

---

## 6. Fase E — Simulator jadi mode demo yang sah

- [ ] Label "Simulation — not hardware data" di setiap angka simulator (lengkapi Reports + Export)
- [ ] Simulator mengikuti state machine baru (arm/start/pause/stop)
- [x] Fitur inject box (sudah ada, dipertahankan)

---

## 7. Fase F — Deploy

Bukti selesai: buka dari hotspot HP di kampus, login, lihat data, kirim perintah.

- [x] `npm run build` → `dist/` disajikan Express (**satu origin**), terverifikasi
- [x] cloudflared: `clara.` → `:3001`, `mqtt.` → mosquitto WS `:9001` (`api.` tidak dipakai)
- [ ] `.nvmrc` pin Node 22.x (kalau build di CI)
- [ ] Kalau pakai Cloudflare Pages: `functions/api/[[path]].js` + Cloudflare Access
- [x] Uji dari jaringan luar rumah — berhasil diakses user (9 Des)

---

## 8. Firmware — ESP1 (sensor station)

- [!] **Koreksi:** perangkat fisik hanya **1× TCS34725** + **3× IR lajur** (MERAH/KUNING/BIRU),
      bukan 3 sensor warna. Rencana lama salah asumsi.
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
