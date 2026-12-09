# CLARA — Rencana Arsitektur (revamp WAN + MQTT + PostgreSQL)

Status: **rencana, belum dieksekusi.** Dokumen ini hasil diskusi desain, bukan deskripsi
kode yang sudah ada. Kode yang berjalan sekarang masih versi lama (Express + SQLite +
HTTP polling). Lihat `docs/PROGRES-DAN-LANJUTAN.md` untuk kondisi aktual.

Rencana perbaikan web yang lebih rinci: **[RENCANA-PERBAIKAN-WEB.md](RENCANA-PERBAIKAN-WEB.md)**.

## Riwayat revisi

| Versi | Tanggal | Perubahan |
|---|---|---|
| 1 | 9 Des 2026 | Draf awal: WAN, MQTT-over-WSS, skema Postgres, ESP-NOW |
| 2 | 9 Des 2026 | **Penomoran ESP diseragamkan** (ESP1 = station, ESP2 = robot; dokumen lama terbalik). Keputusan hosting web. Keputusan SQLite vs Postgres. Temuan audit kode yang menghalangi deploy publik. |

---

## 0. Penomoran perangkat (disepakati)

Dokumen lama (`CONTROL-AND-SORTING.md`, kode simulator) memakai penomoran **terbalik**:
"ESP32 · 02" = station sensor, "ESP32 · 01" = robot. Itu sumber kebingungan dan sudah
berulang kali salah tafsir. Untuk semua dokumen dan kode baru:

| Nama | Peran | Isi |
|---|---|---|
| **ESP1** | sensor station (tetap di titik pickup) | TCS34725 ×3 (zona 1/2/3), IR break-beam ×3 |
| **ESP2** | robot + gateway | PCA9685 → 6 servo, INA226 (V/I/P), **satu-satunya** klien MQTT |

Kalau ada dokumen lama yang menyebut "ESP32 · 01 = robot", itu **warisan penomoran lama**,
bukan perangkat berbeda.

---

## 1. Perubahan kondisi dibanding versi sekarang

Versi sekarang mengasumsikan:

- backend, database, dan ESP berada di **satu LAN**;
- komunikasi perangkat lewat **HTTP polling** (`GET /api/device/commands` → `POST .../ack`);
- database **SQLite** (`node:sqlite`) di `data/clara.sqlite`;
- web mengirim **sudut per-joint** (mode Manual), preview PS4, mode Autonomous.

Kondisi aktual project:

- server di **rumah**, alat di **kampus** → bukan LAN, tidak ada IP publik yang bisa diandalkan (CGNAT);
- internet di kampus lewat **hotspot HP** → inbound ke ESP mustahil, semua koneksi harus **outbound**;
- durasi operasi **3–4 jam per sesi** (bukan sistem kontinu);
- web lama perlu **refactor**, bukan tambal.

Konsekuensi: kontrak HTTP polling lama tidak dipakai lagi, tetapi **model data dan sebagian UI
masih layak dipertahankan** (lihat `RENCANA-PERBAIKAN-WEB.md`).

---

## 2. Prinsip desain

1. **Internet untuk monitoring + supervisor, bukan control loop.** Keputusan sortir per objek
   harus tetap jalan walau internet mati. Kontrol cepat ada di lokal (ESP-NOW).
2. **Semua koneksi outbound.** ESP dial keluar ke broker; tidak ada port rumah yang dibuka.
3. **Broker bukan database.** Pesan bisa hilang; kebenaran data ada di PostgreSQL.
4. **Idempoten.** Setiap event punya ID unik; resend tidak boleh menggandakan baris.
5. **Simpan data mentah, hitung turunan belakangan.** Raw RGB disimpan supaya bisa
   re-klasifikasi tanpa mengulang eksperimen.
6. **Fail-safe di firmware, bukan di web.** Tombol e-stop di browser bukan e-stop.

---

## 3. Topologi target

```text
KAMPUS                                          RUMAH (farel-server)

ESP1  sensor station                            cloudflared
  TCS34725 ×3  = zona 1/2/3                       ├─ wss://mqtt.<domain>    → mosquitto :9001 (WS)
  IR break-beam ×3                                ├─ https://api.<domain>   → backend :3001
        │ ESP-NOW (2.4 GHz, 1–10 ms)              └─ https://clara.<domain> → static web
        ▼
ESP2  robot + gateway
  PCA9685 → 6 servo                                   mosquitto  (auth + ACL, tanpa anon)
  INA226  → V / I / P                                 Backend    (REST + MQTT client + collector)
        │                                             PostgreSQL  (internal docker network)
        │ WSS 443 outbound ke broker
        └──────────────────────────────────────►

Browser (operator/dosen, dari mana saja)
        │ HTTPS
        └──────────────────────────────────────► Backend ──publish──► broker ──► ESP2
```

| Komponen | Peran |
|---|---|
| ESP1 | baca 3 zona (warna + IR), klasifikasi, kirim paket ESP-NOW ber-`seq` |
| ESP2 | gerakkan lengan, baca INA226, **satu-satunya** koneksi MQTT (gateway), state machine |
| Mosquitto | fan-out event ke collector, kanal perintah, status retained + LWT |
| Backend (Express/FastAPI) | REST untuk web, publisher perintah, collector batch ke Postgres |
| PostgreSQL | sumber kebenaran data (run, event, telemetri) |
| cloudflared | satu-satunya jalan masuk; tidak ada port rumah yang dibuka |

**Keputusan: ESP2 jadi uplink tunggal.** Dua sesi TLS di ESP32 (≈40–50 KB RAM per sesi +
buffer WebSocket) terlalu mepet untuk 4 jam non-stop, dan dua reconnect loop = dua titik gagal.
ESP1 cukup bicara ESP-NOW dan menyimpan buffer sendiri di LittleFS sebagai cadangan.

**Alternatif yang ditolak:** broker cloud (HiveMQ/EMQX free tier) — sah dan menghilangkan tunnel,
tapi data lewat pihak ketiga, ada limit, dan ACL tetap harus dikerjakan. Self-hosted + tunnel
dipilih karena pola `cloudflared` sudah dikenal (WS AngklungineX).

---

## 4. Kenapa MQTT-over-WebSocket di port 443

- Cloudflare Tunnel (gratis) hanya mem-proxy HTTP/HTTPS/WebSocket. Port TCP arbitrer (1883/8883)
  tidak bisa → MQTT polos tidak akan sampai.
- Firewall kampus umumnya memblokir 1883, tetapi meloloskan 443.
- Jadi: mosquitto `listener 9001` dengan `protocol websockets` (lokal), cloudflared expose
  sebagai `wss://mqtt.<domain>`.

Konsekuensi firmware: `PubSubClient` **tidak bisa** WebSocket. Perlu library MQTT-over-WS
atau `arduinoWebSockets` + client MQTT di atasnya. Ini masuk estimasi kerja, bukan detail kecil.
`wss` = TLS wajib. Tidak ada MQTT plaintext lewat internet.

---

## 5. Database: PostgreSQL (keputusan)

**Keputusan: PostgreSQL**, container, meski SQLite yang sekarang cukup secara teknis.

Fakta server (diukur 9 Des 2026): RAM 6.7 GB (available ~3.9 GB), disk sisa 79 GB,
Node v22.23.2, Docker 29.1.3, **tidak ada** listener 5432. Postgres container realistis
+150–300 MB RAM → masih aman, tapi ini bukan server kosong.

Alasan memilih Postgres (semua soal kerja, bukan performa):

1. **Collector dan web menulis/membaca bersamaan.** `node:sqlite` menyerialkan writer; batch
   insert 500 baris sambil dashboard polling memunculkan `SQLITE_BUSY`. Bisa diakalin dengan
   WAL + `busy_timeout`, tapi itu bug yang muncul di tengah demo 4 jam. Postgres punya MVCC native.
2. **Laporan.** Agregat per run/warna, `power_max` per siklus, window untuk deteksi lonjakan
   arus. Di SQLite menyiksa (`julianday`, tidak ada `FILTER`); di Postgres satu query.
   Laporan adalah bagian yang dinilai.
3. **Debug dari laptop.** Postgres bisa diakses `docker exec psql` / SSH tunnel. SQLite = file
   biner di server.

Yang **tidak** dipakai: TimescaleDB, partisi, job retensi. Volume 4 jam tidak menuntut itu
(lihat tabel estimasi di §6).

Target konfigurasi: RAM limit 512 MB, `shared_buffers` 128 MB, `max_connections` 30,
port 5432 **tidak** di-expose keluar host, volume Docker atau bind `~/CLARA-IOT/data/pg`.

Migrasi dari `data/clara.sqlite`: **data simulasi tidak dimigrasi** (tidak ada nilai).
Skema baru langsung. Data lama cukup di-arsip CSV kalau masih dibutuhkan untuk laporan.

---

## 6. Skema PostgreSQL

Aturan: **tabel per bentuk data**, bukan per sensor dan bukan satu tabel serba-JSON.

- Tabel per sensor (tcs1/tcs2/tcs3) → query jadi UNION, nambah sensor ke-4 harus ubah semua query.
- Satu tabel semua sensor (model `measurements` yang sekarang) → sparse, index tidak kepakai,
  tidak bisa constraint.
- **Warna + IR digabung per zona** (objek dan titik yang sama).
- **Power dipisah** (beda orde: 1 baris per objek vs 1 sampel per detik).

```sql
CREATE TABLE runs (
  id           BIGSERIAL PRIMARY KEY,
  code         TEXT UNIQUE NOT NULL,          -- 'RUN-20261209-1'
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at     TIMESTAMPTZ,
  operator     TEXT,
  mode         TEXT NOT NULL DEFAULT 'auto',  -- auto | manual | calibrate
  notes        TEXT,
  total_ok     INT DEFAULT 0,
  total_fail   INT DEFAULT 0,
  energy_wh    NUMERIC(10,3),
  status       TEXT NOT NULL DEFAULT 'active' -- active | closed | aborted
);

CREATE TABLE devices (
  id           TEXT PRIMARY KEY,              -- 'CLARA-ESP1' / 'CLARA-ESP2'
  role         TEXT NOT NULL,                 -- station | robot
  fw_version   TEXT,
  last_seen    TIMESTAMPTZ,
  online       BOOLEAN DEFAULT false
);

-- 1 baris = 1 objek di 1 zona (3 zona per objek)
CREATE TABLE zone_readings (
  id           BIGSERIAL PRIMARY KEY,
  run_id       BIGINT NOT NULL REFERENCES runs(id),
  object_seq   BIGINT NOT NULL,
  zone         SMALLINT NOT NULL CHECK (zone BETWEEN 1 AND 3),
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  device_ts    BIGINT,                        -- millis sejak boot, pembanding saja
  r SMALLINT, g SMALLINT, b SMALLINT, clear SMALLINT NOT NULL,
  color_class  TEXT,                          -- blue|red|yellow|unknown
  ir_triggered BOOLEAN,
  ir_raw       SMALLINT,
  UNIQUE (run_id, object_seq, zone)
);
CREATE INDEX zone_readings_run ON zone_readings (run_id, object_seq);

-- INA226, time series. 1 Hz default.
CREATE TABLE power_samples (
  run_id      BIGINT NOT NULL REFERENCES runs(id),
  received_at TIMESTAMPTZ NOT NULL,
  voltage     NUMERIC(6,3),
  current     NUMERIC(7,3),
  power_w     NUMERIC(8,3),
  PRIMARY KEY (run_id, received_at)
);

-- fakta bisnis: hasil akhir per objek. Tabel bintang untuk laporan.
CREATE TABLE sorting_events (
  id           BIGSERIAL PRIMARY KEY,
  run_id       BIGINT NOT NULL REFERENCES runs(id),
  event_id     TEXT UNIQUE NOT NULL,          -- dedupe resend
  object_seq   BIGINT UNIQUE NOT NULL,
  color_final  TEXT NOT NULL,
  target_bin   TEXT,
  actual_bin   TEXT,
  success      BOOLEAN NOT NULL,
  disposition  TEXT NOT NULL DEFAULT 'sorted',-- sorted | rejected | held
  cycle_ms     INT,
  power_avg_w  NUMERIC(8,3),
  power_max_w  NUMERIC(8,3),
  error_code   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- perintah dari web; sumber kebenaran "sudah dilaksanakan atau belum"
CREATE TABLE commands (
  rid         TEXT PRIMARY KEY,               -- request id, dikirim ke ESP2
  run_id      BIGINT REFERENCES runs(id),
  type        TEXT NOT NULL,                  -- arm|start|pause|stop|home|mode
  payload     JSONB NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL DEFAULT 'pending',-- pending|dispatched|completed|failed|timeout
  issued_by   TEXT,
  issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  acked_at    TIMESTAMPTZ,
  message     TEXT
);
```

Catatan:

- Insert telemetri pakai `COPY`/batch, bukan satu `INSERT` per baris.
- `event_id` = `run_id + object_seq`. Wajib `ON CONFLICT DO NOTHING`.
- Timestamp: `received_at` diisi server (otoritatif). Jam ESP tidak dipercaya; `device_ts`
  hanya untuk urutan/relatif.
- Volume 3,5 jam: `sorting_events` ~3.150 (siklus 4 s) + `zone_readings` ~9.450,
  `power_samples` 12.600 @1 Hz atau 126.000 @10 Hz (~5 MB). Postgres biasa cukup, tanpa
  TimescaleDB/partisi.

---

## 7. Kontrak MQTT

Prefix `clara/`. Payload JSON, kunci pendek (RAM ESP terbatas).

| Topik | Arah | Retain | QoS | Isi |
|---|---|---|---|---|
| `clara/esp2/status` | ESP2→ | ya | 1 | state machine, armed, mode, run_id, fw. **LWT = offline** |
| `clara/esp2/telemetry` | ESP2→ | **tidak** | 0 | `{"run":"...","v":5.02,"i":1.1,"p":5.5}` |
| `clara/esp2/event` | ESP2→ | tidak | 1 | hasil siklus per objek (lihat bawah) |
| `clara/esp2/station` | ESP2→ | ya | 1 | forward status ESP1: `{"online":true,"peer":true,"rssi":-58}` |
| `clara/esp2/ack` | ESP2→ | tidak | 1 | `{"rid":"a1b2c3d4","ok":true,"msg":"..."}` |
| `clara/esp2/cmd` | →ESP2 | tidak | 1 | `{"rid":"a1b2c3d4","cmd":"start","v":null,"exp":...}` |
| `clara/backend/health` | Backend→ | ya | 1 | `{"db":true,"queue":0}` |

Payload event:

```json
{
  "run": "RUN-20261209-1",
  "event_id": "0001-0042",
  "seq": 42,
  "col": "red",
  "zones": [
    {"z": 1, "r": 812, "g": 120, "b": 95, "c": 1100, "ir": 1},
    {"z": 2, "r": 790, "g": 118, "b": 90, "c": 1090, "ir": 1},
    {"z": 3, "r": 801, "g": 122, "b": 99, "c": 1210, "ir": 1}
  ],
  "bin": "upper_left",
  "ok": true,
  "cycle_ms": 3820,
  "p_avg": 5.4,
  "p_max": 9.1
}
```

Aturan:

- **Retain hanya untuk status/station.** Telemetri dan event yang di-retain akan mengirim sampel
  basi ke subscriber baru → dashboard menampilkan data palsu.
- QoS event = 1 (at-least-once, dedupe `event_id`); telemetri = 0; cmd = 1 + wajib ACK.
- `clara/esp2/cmd` **bukan** jalur realtime. Perintah datang tiap beberapa menit, bukan tiap frame.

### ACL (mosquitto)

| User | Publish | Subscribe |
|---|---|---|
| `esp2` | `clara/esp2/#` | `clara/esp2/cmd` |
| `backend` | `clara/backend/#`, `clara/esp2/cmd` | `clara/+/status`, `clara/+/telemetry`, `clara/+/event`, `clara/+/station`, `clara/+/ack` |
| `web-<token>` (opsional) | `clara/esp2/cmd` | — |

`allow_anonymous false`, `password_file`, ACL file. Port 5432, 9001, 1883 **tidak** di-expose.

---

## 8. Protokol perintah + state machine

| cmd | arti |
|---|---|
| `arm` | siapkan alat, kunci posisi awal, izinkan jalan |
| `start` | mulai siklus, buka `run` baru |
| `pause` | tahan setelah objek di tengah selesai |
| `stop` | hentikan, tutup `run` |
| `home` | kembali ke pose awal terkalibrasi |
| `mode` | `{"cmd":"mode","v":"auto"|"manual"|"calibrate"}` |

Status yang tampil di web per perintah: `pending → dispatched → completed` / `failed` / `timeout`
(30 s). **Jangan** tampilkan "berhasil" hanya karena publish sukses.

State machine ESP2:

```text
BOOT → IDLE → ARMED → RUNNING ⇄ PAUSED
                  ↘        ↘
                   FAULT ←──┘        (watchdog 5 s tanpa heartbeat/cmd → motor berhenti)
```

- `start` ditolak kalau state ≠ ARMED, kalibrasi tidak valid, atau ESP1 tidak terdeteksi.
- Web men-disable tombol sesuai state retained, bukan menebak dari klik sebelumnya.
- Satu `run` aktif = `runs.ended_at IS NULL`; auto-close kalau tak ada heartbeat > 10 menit.

### Teleoperation realtime — tidak dibuat

Slider servo realtime dari browser ditolak: 100–300 ms + jitter + kemungkinan putus.
Kalau butuh jog manual saat kalibrasi, pakai **tombol fisik di alat** atau mode `calibrate`
dengan perintah inkremental yang di-queue di ESP2 (bukan streaming).

Catatan: implementasi sekarang **punya** mode Manual per-joint dari browser
(`POST /api/commands {type:'servo', payload:{channel,angle}}`). Itu warisan asumsi LAN dan
harus diganti sebelum deploy WAN (lihat `RENCANA-PERBAIKAN-WEB.md` §5).

---

## 9. Paket ESP-NOW (ESP1 → ESP2)

```c
typedef struct {
  uint8_t  magic;      // 0xC1
  uint8_t  ver;        // 1
  uint8_t  type;       // 1=detection, 2=clear, 3=heartbeat, 4=ack
  uint32_t seq;        // counter objek, naik monoton
  uint16_t r[3], g[3], b[3], c[3];
  uint8_t  ir_mask;    // bit 0..2 per zona
  int8_t   color;      // 0=unknown,1=blue,2=red,3=yellow
  uint32_t ms;         // millis() sejak boot
  uint16_t crc;        // CRC16 isi paket
} detection_t;
```

- ESP2 balas `ack` berisi `seq`; ESP1 baru hapus dari buffer LittleFS setelah ACK.
- Paket dengan `seq` yang sudah diterima **diabaikan** (dedupe di sisi robot).
- Paket lebih tua dari 5 detik diabaikan (stale) — jangan menggerakkan lengan untuk objek
  yang sudah diangkat operator.
- `clear` dikirim saat beam normal → syarat "station rearmed" sebelum objek berikutnya diterima.
- Jangan mengandalkan urutan waktu antar ESP untuk mencocokkan objek; `seq` adalah kuncinya.

---

## 10. Keamanan

Inbound sama sekali tidak dibuka; ini menghilangkan sebagian besar kelas serangan, tapi bukan semua.

- TLS wajib (`wss`), auth per device, ACL ketat. Tanpa ACL, ESP mana pun bisa memerintah lengan.
- Kredensial broker **tidak boleh** ada di bundle JavaScript. Kalau web mau publish langsung:
  login ke backend → token 5 menit → `username=token` (ACL publish-only ke `cmd`).
  Alternatif (lebih sederhana, dipilih default): web → backend → broker. Tambahan 1–5 ms,
  tidak berarti dibanding WAN 100–300 ms.
- Backend: sesi cookie (pola lama sudah ada), role admin/observer, rate limit endpoint perintah.
- `armed` state: alat tidak bergerak sampai di-arm, dan kembali IDLE kalau tak ada heartbeat.
- E-stop **fisik** (tombol NC → relay catu daya motor). Wajib ada; jelaskan di laporan sebagai fail-safe.
- Jangan commit `.env`, token, password broker, atau kunci cloudflare.

---

## 11. Risiko lapangan (yang biasanya menggagalkan demo)

| Risiko | Mitigasi |
|---|---|
| Hotspot HP tidur / mati otomatis | setting "jangan putuskan hotspot saat tanpa perangkat", HP tetap charging, uji 4 jam non-stop |
| Channel WiFi hotspot berubah saat reconnect | ESP-NOW re-handshake; kode tidak boleh mengasumsikan peer selalu ada |
| WiFi kampus enterprise (802.1X) / captive portal | **tidak dipakai** — sudah diputuskan pakai hotspot HP |
| Client isolation WiFi kampus | tidak relevan karena ESP-NOW |
| Tunnel putus 10–30 s | buffer LittleFS di kedua ESP + resend; `event_id` unik + `ON CONFLICT` |
| ESP32 hanya 2.4 GHz | hotspot HP di 2.4 GHz, jangan 5 GHz |
| Keepalive WS | < 60 s; Cloudflare memutus koneksi idle |
| Jam ESP ngawur | NTP + `received_at` server otoritatif |
| Kuota habis karena reconnect loop | backoff eksponensial, bukan tight loop |
| IP gateway hotspot berubah | pakai nama domain, jangan hardcode IP |

Rencana uji wajib sebelum sidang: jalankan **dari kampus** (bukan dari rumah) minimal 2 jam,
plus simulasi cabut internet 30 detik untuk membuktikan alat tetap memilah.

---

## 12. Hosting web (keputusan)

Cloudflare Pages dan Vercel **hanya hosting statis** — hasil `vite build`. Yang tidak bisa
dipindah ke sana: Express server, PostgreSQL, sesi/bcrypt, multer/ExcelJS, MQTT client long-lived.
Collector MQTT yang terus terhubung ke broker bukan bentuk serverless — Pages Functions dan
Vercel Functions hanya untuk request-response pendek.

| Aspek | Cloudflare Pages | Vercel Hobby |
|---|---|---|
| Biaya | gratis | gratis |
| Bandwidth | tidak dibatasi (fair use) | 100 GB/bulan |
| Build/bulan | 500 (proyek ini butuh ~5) | 100 deploy/hari |
| Build timeout | 20 menit | 45 menit |
| Komersial | boleh | **tidak boleh** (personal only) |
| Ekosistem | sudah pakai CF tunnel + DNS | akun/DNS terpisah |
| Node default | 22.23.4 (pin via `.nvmrc` / `NODE_VERSION`) | Node 22.x |

**Keputusan: Cloudflare Pages, dan hanya kalau benar-benar dibutuhkan.** Frontend statis di
Pages, backend + Postgres + MQTT tetap di farel-server lewat cloudflared.

Dua cara menyambungkan, konsekuensinya berbeda:

**A. Satu origin via Express (default, disarankan).** `server/index.mjs` sudah menyajikan `dist/`
(baris 381–384). Build → `dist/` → cloudflared → `https://clara.<domain>`. Nol CORS,
nol masalah cookie, nol pipeline build kedua, tidak butuh akun hosting tambahan.

**B. Frontend di Pages + proxy Function.** Butuh `functions/api/[[path]].js` yang forward ke
`https://api.<domain>/api/*`, supaya browser hanya melihat satu origin. Tanpa proxy ini, tiga
hal di kode sekarang langsung gagal (§13 nomor 1–3). Kalau B dipilih, tambahkan juga Cloudflare
Access di depan project Pages (Zero Trust gratis ≤50 user).

---

## 13. Temuan audit kode yang menghalangi deploy publik

Dari `server/index.mjs`, `src/main.tsx`, `README.md` (diperiksa 9 Des 2026):

| # | Temuan | Lokasi | Akibat kalau deploy apa adanya |
|---|---|---|---|
| 1 | Origin allowlist hardcoded (`127.0.0.1:3001`, `5173`, `localhost`) | `server/index.mjs:26-30` | POST dari domain publik → **403 Origin not allowed** |
| 2 | Cookie sesi `sameSite: 'strict'`, tanpa `secure` | `server/index.mjs:75` | cross-origin: cookie tidak terkirim; HTTPS: cookie tanpa `Secure` |
| 3 | Password default ditampilkan di menu login | `src/main.tsx:484,487` | kredensial admin terbuka untuk publik |
| 4 | Mode Manual per-joint dari browser | `server/index.mjs:180`, `:334` | teleoperation realtime lewat WAN → tidak layak |
| 5 | `GET /api/device/commands` polling | `server/index.mjs:289` | butuh inbound HTTP ke server; di WAN mati |
| 6 | `POST /api/device/cycles` tanpa ID | `server/index.mjs:306` | retry firmware menggandakan siklus |
| 7 | README menyebut Node 24 LTS | `README.md:7` | server punya v22.23.2; `node:sqlite` jalan tapi `ExperimentalWarning` |
| 8 | `.env.example` masih `DATABASE_PATH=*.sqlite` | `.env.example:3` | menyesatkan setelah pindah Postgres |

Nomor 1–3 wajib beres sebelum ada yang bisa mengakses domain dari luar.

---

## 14. Urutan kerja

| Fase | Isi | Bukti selesai |
|---|---|---|
| 0 | Dokumen ini + rencana web | di-push |
| 1 | Postgres + DDL + collector batch (tanpa MQTT, isi dari simulator) | dashboard lama tampil dari Postgres |
| 2 | Mosquitto + cloudflared `wss://mqtt.<domain>` | `mosquitto_sub` dari luar rumah connect |
| 3 | Firmware ESP2: MQTT-over-WS, state machine, INA, buffer offline, LWT, watchdog | status + telemetri masuk DB dari kampus |
| 4 | Firmware ESP1 + ESP-NOW + ACK + buffer | event per objek masuk DB, akurasi terukur |
| 5 | Refactor web (lihat `RENCANA-PERBAIKAN-WEB.md`) | tombol arm/start/stop memberi status jujur |
| 6 | Uji WAN 2–4 jam dari kampus + uji putus internet | log run lengkap, tanpa data hilang |

Fase 1 dan 2 bisa paralel. Fase 3–4 bergantung hardware; jangan menulis "sudah terintegrasi"
sebelum keduanya lulus uji.

---

## 15. Keputusan yang masih terbuka

Sudah diputuskan: gateway tunggal ESP2 (§3), PostgreSQL (§5), Cloudflare Pages hanya bila
dibutuhkan (§12), e-stop fisik wajib, teleoperation realtime tidak dibuat.

1. Kontrol level 1 saja (6 perintah) atau tambah job queue "sortir N objek lalu berhenti"?
2. Rate INA: 1 Hz (default) atau 10 Hz?
3. Mode PS4 / Gamepad: dipertahankan di UI atau dihapus sampai `.ino` tersedia?
4. Migrasi data SQLite lama: dibuang (arsip CSV) atau dimigrasi ke `power_samples`?
5. Domain: `clara.` / `api.` / `mqtt.` di `farelfirdaus.site` atau domain terpisah?

---

## 16. Ringkasan satu paragraf

ESP1 membaca 3 zona (warna+IR) dan mengirim paket ESP-NOW ber-`seq` ke ESP2; ESP2 menggerakkan
lengan, membaca INA226, menjalankan state machine, dan menjadi **satu-satunya** klien MQTT lewat
`wss://mqtt.<domain>:443` (cloudflared → mosquitto WS). Collector di server menulis batch ke
PostgreSQL dengan `event_id` unik, sehingga resend tidak menggandakan data. Web berfungsi sebagai
**dashboard + supervisor** (arm/start/pause/stop/home/mode) lewat backend, bukan joystick realtime.
Keputusan sortir tetap lokal, jadi alat tetap memilah walau internet mati; yang hilang saat putus
hanya data live, dan itu diisi ulang dari buffer LittleFS.
