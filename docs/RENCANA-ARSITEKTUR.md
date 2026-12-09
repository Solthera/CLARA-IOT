# CLARA — Rencana Arsitektur (revamp WAN + MQTT + PostgreSQL)

Status: **rencana, belum dieksekusi.** Dokumen ini hasil diskusi desain, bukan deskripsi
kode yang sudah ada. Kode yang berjalan sekarang masih versi lama (Express + SQLite +
HTTP polling). Lihat `docs/PROGRES-DAN-LANJUTAN.md` untuk kondisi aktual.

Tanggal: 9 Desember 2026.

---

## 1. Perubahan kondisi dibanding versi sekarang

Versi sekarang (dibuat sebelumnya) mengasumsikan:

- backend, database, dan ESP32 berada di **satu LAN**;
- komunikasi perangkat lewat **HTTP polling** (`GET /api/device/commands`) ke `127.0.0.1:3001`;
- database **SQLite** di `data/clara.sqlite`;
- web mengirim **sudut per-joint** (mode Manual), preview PS4, dan mode Autonomous.

Kondisi aktual project:

- server di **rumah**, alat di **kampus** → bukan LAN, tidak ada IP publik yang bisa diandalkan (CGNAT);
- internet di kampus lewat **hotspot HP** → inbound ke ESP mustahil, jadi semua koneksi harus **outbound**;
- durasi operasi **3–4 jam per sesi** (bukan sistem kontinu);
- web lama perlu **refactor**, bukan tambal.

Konsekuensi: dokumen ini menggantikan asumsi "satu LAN + HTTP polling". Kontrak HTTP lama
tidak dipakai lagi, tetapi **model data dan halaman UI-nya sebagian masih layak dipertahankan**.

---

## 2. Prinsip desain

1. **Internet untuk monitoring + supervisor, bukan control loop.**
   Keputusan sortir per objek harus tetap jalan walau internet mati. Kontrol cepat ada di lokal (ESP-NOW).
2. **Semua koneksi outbound.** ESP dial keluar ke broker; tidak ada port yang dibuka ke internet.
3. **Broker bukan database.** Pesan bisa hilang; kebenaran data ada di PostgreSQL.
4. **Idempoten.** Setiap event punya ID unik; resend tidak boleh menggandakan baris.
5. **Simpan data mentah, hitung turunan belakangan.** Raw RGB disimpan supaya bisa re-klasifikasi
   tanpa mengulang eksperimen.
6. **Fail-safe di firmware, bukan di web.** Tombol e-stop di browser bukan e-stop.

---

## 3. Topologi target

```text
KAMPUS                                          RUMAH (farel-server)

ESP32 · 02  (sensor station)                    cloudflared
  TCS34725 ×3  = zona 1/2/3                       ├─ wss://mqtt.<domain>    → mosquitto :9001 (WS)
  IR break-beam ×3                                ├─ https://api.<domain>   → FastAPI :8000
        │ ESP-NOW (2.4 GHz, 1–10 ms)              └─ https://clara.<domain> → static web
        ▼
ESP32 · 01  (robot + gateway)
  PCA9685 → 6 servo                                   mosquitto  (auth + ACL, tanpa anon)
  INA226  → V / I / P                                 FastAPI    (REST + MQTT client + collector)
        │                                             PostgreSQL  (internal docker network)
        │ WSS 443 outbound ke broker
        └──────────────────────────────────────►

Browser (dosen/operator, dari mana saja)
        │ HTTPS
        └──────────────────────────────────────► FastAPI  ──publish──► broker ──► ESP32 · 01
```

Pembagian peran:

| Komponen | Peran |
|---|---|
| ESP32 · 02 | baca 3 zona (warna + IR), klasifikasi, kirim paket ESP-NOW ber-`seq` |
| ESP32 · 01 | gerakkan lengan, baca INA226, **satu-satunya** koneksi MQTT (gateway), state machine |
| Mosquitto | fan-out event ke collector, kanal perintah, status retained + LWT |
| FastAPI | REST untuk web, publisher perintah, collector batch ke Postgres |
| PostgreSQL | sumber kebenaran data (run, event, telemetri) |
| cloudflared | satu-satunya jalan masuk; tidak ada port rumah yang dibuka |

**Keputusan: ESP32 · 01 jadi uplink tunggal.** Dua sesi TLS di ESP32 (≈40–50 KB RAM per sesi
+ buffer WebSocket) terlalu mepet untuk 4 jam non-stop, dan dua reconnect loop = dua titik gagal.
ESP32 · 02 cukup bicara ESP-NOW dan menyimpan buffer sendiri di LittleFS sebagai cadangan.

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

## 5. Skema PostgreSQL

Aturan: **tabel per bentuk data**, bukan per sensor dan bukan satu tabel serba-JSON.

- Tabel per sensor (tcs1/tcs2/tcs3) → query jadi UNION, nambah sensor ke-4 harus ALTER semua query.
- Satu tabel semua sensor → sparse (setengah kolom NULL), index tidak kepakai, tidak bisa constraint.
- **Warna + IR digabung per zona**, karena keduanya mengukur objek yang sama di titik yang sama.
- **Power dipisah** karena beda orde: 1 baris per objek vs 1 sampel per detik.

```sql
-- satu sesi operasi (3–4 jam)
CREATE TABLE runs (
  id           BIGSERIAL PRIMARY KEY,
  code         TEXT UNIQUE NOT NULL,          -- 'RUN-20261209-1'
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at     TIMESTAMPTZ,
  operator     TEXT,
  mode         TEXT NOT NULL DEFAULT 'auto',   -- auto | manual | calibrate
  notes        TEXT,
  total_ok     INT DEFAULT 0,
  total_fail   INT DEFAULT 0,
  energy_wh    NUMERIC(10,3),
  status       TEXT NOT NULL DEFAULT 'active'  -- active | closed | aborted
);

CREATE TABLE devices (
  id           TEXT PRIMARY KEY,               -- 'CLARA-ESP32-01'
  role         TEXT NOT NULL,                  -- robot | station
  fw_version   TEXT,
  last_seen    TIMESTAMPTZ,
  online       BOOLEAN DEFAULT false
);

-- 1 baris = 1 objek di 1 zona (3 zona per objek)
CREATE TABLE zone_readings (
  id           BIGSERIAL PRIMARY KEY,
  run_id       BIGINT NOT NULL REFERENCES runs(id),
  object_seq   BIGINT NOT NULL,                -- counter objek dari ESP32-02
  zone         SMALLINT NOT NULL CHECK (zone BETWEEN 1 AND 3),
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  device_ts    BIGINT,                         -- millis sejak boot, pembanding saja
  r SMALLINT, g SMALLINT, b SMALLINT, clear SMALLINT NOT NULL,
  color_class  TEXT,                           -- blue|red|yellow|unknown
  ir_triggered BOOLEAN,
  ir_raw       SMALLINT,
  UNIQUE (run_id, object_seq, zone)
);
CREATE INDEX zone_readings_run ON zone_readings (run_id, object_seq);

-- INA226, time series. 1 Hz cukup; 10 Hz = 126k baris/sesi (tetap sanggup, tapi tak perlu)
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
  event_id     TEXT UNIQUE NOT NULL,           -- dedupe resend
  object_seq   BIGINT UNIQUE NOT NULL,
  color_final  TEXT NOT NULL,
  target_bin   TEXT,
  actual_bin   TEXT,
  success      BOOLEAN NOT NULL,
  disposition  TEXT NOT NULL DEFAULT 'sorted', -- sorted | rejected | held
  cycle_ms     INT,
  power_avg_w  NUMERIC(8,3),
  power_max_w  NUMERIC(8,3),
  error_code   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- perintah dari web, sumber kebenaran untuk "sudah dilaksanakan atau belum"
CREATE TABLE commands (
  rid         TEXT PRIMARY KEY,                -- request id, dikirim ke ESP
  run_id      BIGINT REFERENCES runs(id),
  type        TEXT NOT NULL,                   -- arm|start|pause|stop|home|mode
  payload     JSONB NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL DEFAULT 'pending', -- pending|dispatched|completed|failed|timeout
  issued_by   TEXT,
  issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  acked_at    TIMESTAMPTZ,
  message     TEXT
);
```

Catatan:

- Insert telemetri pakai `COPY`/batch, bukan satu `INSERT` per baris.
- `event_id` = `run_id + object_seq` (atau UUID pendek dari ESP32-01). Wajib `ON CONFLICT DO NOTHING`.
- Timestamp: `received_at` diisi server (otoritatif). Jam ESP tidak dipercaya; `device_ts`
  hanya untuk urutan/relatif.
- **Tanpa** TimescaleDB, partisi, atau job retensi — volume 4 jam tidak menuntut itu.
  Simpan 10 run terakhir, sisanya export CSV lalu arsip.
- Migrasi dari SQLite lama: tabel `measurements(device_id, sensor_id, value, unit, timestamp, source)`
  → `power_samples` (sensor voltage/current/power/energy) dan `zone_readings` (red/green/blue/presence).
  Data simulasi sebaiknya **tidak** dimigrasi; tandai arsip saja.

### Estimasi volume (3,5 jam operasi)

| Data | Rate | Baris/sesi |
|---|---|---|
| `sorting_events` + `zone_readings` (siklus 4 s) | 0,25 objek/s | ~3.150 objek / ~9.450 zona |
| `power_samples` @ 1 Hz | 1 Hz | 12.600 |
| `power_samples` @ 10 Hz | 10 Hz | 126.000 (~5 MB) |

Artinya Postgres biasa sudah lebih dari cukup. 1 Hz adalah pilihan default.

---

## 6. Kontrak MQTT

Prefix `clara/`. Semua payload JSON, kunci pendek (RAM ESP terbatas).

| Topik | Arah | Retain | QoS | Isi |
|---|---|---|---|---|
| `clara/esp2/status` | ESP→ | ya | 1 | state machine, armed, mode, run_id, fw. **LWT = offline** |
| `clara/esp2/telemetry` | ESP→ | **tidak** | 0 | `{"run":"...","v":5.02,"i":1.1,"p":5.5}` |
| `clara/esp2/event` | ESP→ | tidak | 1 | hasil siklus per objek (lihat bawah) |
| `clara/esp2/station` | ESP→ | ya | 1 | status ESP32-02 hasil forward: `{"online":true,"peer":true,"rssi":-58}` |
| `clara/esp2/ack` | ESP→ | tidak | 1 | `{"rid":"a1b2c3d4","ok":true,"msg":"..."}` |
| `clara/esp2/cmd` | →ESP | tidak | 1 | `{"rid":"a1b2c3d4","cmd":"start","v":null,"exp":...}` |
| `clara/collector/health` | FastAPI→ | ya | 1 | `{"db":true,"queue":0}` |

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
  basi ke subscriber baru dan membuat dashboard menampilkan data palsu.
- QoS event = 1 (at-least-once, dedupe via `event_id`); telemetri = 0 (kehilangan 1–2 sampel tidak masalah);
  cmd = 1 + wajib ACK.
- `clara/esp2/cmd` **bukan** jalur realtime. Perintah datang tiap beberapa menit, bukan tiap frame.

### ACL (mosquitto)

| User | Publish | Subscribe |
|---|---|---|
| `esp2` | `clara/esp2/#` | `clara/esp2/cmd` |
| `collector` | `clara/collector/#` | `clara/+/status`, `clara/+/telemetry`, `clara/+/event`, `clara/+/station`, `clara/+/ack` |
| `web-<token>` | `clara/esp2/cmd` | — |

- `allow_anonymous false`, `password_file`, ACL file.
- Port 5432, 9001, 1883 **tidak** di-expose keluar docker host.

---

## 7. Protokol perintah + state machine

Perintah yang didukung (jangan lebih dulu):

| cmd | arti |
|---|---|
| `arm` | siapkan alat, kunci posisi awal, izinkan jalan |
| `start` | mulai siklus, buka `run` baru |
| `pause` | tahan setelah objek di tengah selesai |
| `stop` | hentikan, tutup `run` |
| `home` | kembali ke pose awal terkalibrasi |
| `mode` | `{"cmd":"mode","v":"auto"|"manual"|"calibrate"}` |

Keyakinan/status yang harus tampil di web, per perintah:
`pending → dispatched → completed` atau `failed` / `timeout` (30 s, sama seperti perilaku sekarang).
**Jangan** tampilkan "berhasil" hanya karena publish sukses.

State machine ESP32 · 01:

```text
BOOT → IDLE → ARMED → RUNNING ⇄ PAUSED
                  ↘        ↘
                   FAULT ←──┘        (watchdog 5 s tanpa heartbeat/cmd → motor berhenti)
```

Aturan:

- `start` ditolak kalau state ≠ ARMED, atau kalibrasi tidak valid, atau ESP32-02 tidak terdeteksi.
- Web men-disable tombol sesuai state retained, bukan menebak dari klik sebelumnya.
- Satu `run` aktif = `runs.ended_at IS NULL`; auto-close kalau tak ada heartbeat > 10 menit.

### Kontrol level 4 (teleoperation realtime) — tidak dibuat

Slider servo realtime dari browser ditolak: 100–300 ms + jitter + kemungkinan putus. Kalau butuh
jog manual saat kalibrasi, pakai **tombol fisik di alat** atau mode `calibrate` dengan
perintah inkremental yang di-queue di ESP (bukan streaming). Ini juga menghemat banyak kerja UI.

---

## 8. Paket ESP-NOW (ESP32-02 → ESP32-01)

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

- ESP32-01 balas `ack` berisi `seq`; ESP32-02 baru hapus dari buffer LittleFS setelah ACK.
- Paket dengan `seq` sudah pernah diterima **diabaikan** (dedupe di sisi robot).
- Paket lebih tua dari 5 detik diabaikan (stale) — jangan menggerakkan lengan untuk objek yang sudah diangkat operator.
- `clear` dikirim saat beam kembali normal → jadi syarat "station rearmed" sebelum objek berikutnya diterima.
- Jangan mengandalkan urutan waktu antar ESP untuk mencocokkan objek; `seq` adalah kuncinya.

---

## 9. Keamanan

Inbound sama sekali tidak dibuka; ini menghilangkan sebagian besar kelas serangan, tapi bukan semua.

- TLS wajib (`wss`), auth per device, ACL ketat. Tanpa ACL, ESP mana pun bisa memerintah lengan.
- Kredensial broker **tidak boleh** ada di bundle JavaScript. Kalau web mau publish langsung,
  alurnya: login ke FastAPI → token 5 menit → `username=token` (ACL publish-only ke `cmd`).
  Alternatif (lebih sederhana, dipilih default): web → FastAPI → broker. Latency tambahan 1–5 ms,
  tidak berarti dibanding WAN 100–300 ms.
- FastAPI: sesi cookie (pola lama sudah ada), role admin/observer, rate limit endpoint perintah.
- `armed` state: alat tidak bergerak sampai di-arm, dan kembali IDLE kalau tak ada heartbeat.
- E-stop **fisik** (tombol NC → relay catu daya motor). Wajib ada; jelaskan di laporan sebagai fail-safe.
- Jangan commit `.env`, token, password broker, atau kunci cloudflare.

---

## 10. Risiko lapangan (yang biasanya menggagalkan demo)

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

## 11. Rencana refactor web

Yang **dipertahankan** (sudah bagus, jangan dibuang):

- Portal 4 kartu + sidebar per modul, tema terang/gelap, login sesi cookie HttpOnly, role admin/pengamat.
- Halaman: dashboard, operations, monitoring (color/IR/power), control, diagnostics, history,
  data (export/import XLSX), reports (PDF), settings, account, notifications, cycles.
- Simulator: berguna untuk demo tanpa hardware — ubah agar menulis ke skema baru, tetap berlabel jelas.

Yang **dibuang / diganti**:

- `GET /api/device/commands` polling + `POST /api/device/cycles` tanpa ID → diganti MQTT + `rid`/`event_id`.
- `measurements` generik → `zone_readings` + `power_samples`.
- Detail login menampilkan password default di UI → hapus untuk deployment publik.
- Mode Manual per-joint realtime dari browser → diganti mode `calibrate` berbasis perintah (bagian 7).
- Preview PS4 via Gamepad API browser: **keputusan terbuka**. Firmware PS4 lama belum ada `.ino`-nya,
  jadi jangan janjikan di UI sebelum ada.

Struktur server yang disarankan:

```text
server/
  index.mjs            # express, routing, sesi, static
  db/pool.mjs          # pg Pool
  db/migrations/*.sql  # skema bagian 5
  api/*.mjs            # routes: runs, events, power, commands, reports, import
  mqtt/client.mjs      # subscribe + publish (satu koneksi, reconnect)
  mqtt/collector.mjs   # buffer → batch INSERT (COPY), dedupe event_id
  simulator.mjs        # generator data → jalur yang sama dengan collector
```

Frontend: `src/api.ts` dipertahankan sebagai satu-satunya lapisan HTTP; halaman tidak diubah
selama bentuk respons dijaga. Perubahan besar hanya di halaman Control (state machine dari
`clara/esp2/status` retained, bukan polling tebakan).

---

## 12. Urutan kerja

| Fase | Isi | Bukti selesai |
|---|---|---|
| 0 | Dokumen ini | di-push |
| 1 | Skema Postgres + migrasi + collector batch (tanpa MQTT, isi dari simulator) | dashboard lama tampil dari Postgres |
| 2 | Mosquitto + cloudflared `wss://mqtt.<domain>` | `mosquitto_sub` dari luar rumah bisa connect |
| 3 | Firmware ESP32-01: WS MQTT, state machine, INA, buffer offline, LWT, watchdog | status + telemetri masuk DB dari kampus |
| 4 | Firmware ESP32-02 + ESP-NOW + ACK + buffer | event per objek masuk DB, akurasi terukur |
| 5 | Refactor web: control berbasis state retained, halaman data baru | tombol arm/start/stop memberi status jujur |
| 6 | Uji WAN 2–4 jam dari kampus + uji putus internet | log run lengkap, tanpa data hilang |

Fase 1 dan 2 bisa paralel. Fase 3 dan 4 bergantung hardware; jangan menulis "sudah terintegrasi"
sebelum keduanya lulus uji.

---

## 13. Keputusan yang masih terbuka

1. Gateaway tunggal ESP32-01: **disetujui?** (default: ya)
2. Kontrol level 1 saja (6 perintah) atau tambah job queue "sortir N objek lalu berhenti"?
3. Rate INA: 1 Hz (default) atau 10 Hz?
4. Mode PS4 / Gamepad: dipertahankan di UI atau dihapus sampai `.ino` tersedia?
5. Migrasi data SQLite lama: dibuang (arsip CSV) atau dimigrasi ke `power_samples`?
6. Domain untuk `mqtt.` / `api.` / web: pakai subdomain `farelfirdaus.site` atau domain terpisah
   untuk project kampus?

---

## 14. Ringkasan satu paragraf

ESP32-02 membaca 3 zona (warna+IR) dan mengirim paket ESP-NOW ber-`seq` ke ESP32-01; ESP32-01
menggerakkan lengan, membaca INA226, menjalankan state machine, dan menjadi **satu-satunya**
klien MQTT lewat `wss://mqtt.<domain>:443` (cloudflared → mosquitto WS). Collector di server
menulis batch ke PostgreSQL dengan `event_id` unik, sehingga resend tidak menggandakan data.
Web berfungsi sebagai **dashboard + supervisor** (arm/start/pause/stop/home/mode) lewat FastAPI,
bukan joystick realtime. Keputusan sortir tetap lokal, jadi alat tetap memilah walau internet mati;
yang hilang saat putus hanya data live di dashboard, dan itu diisi ulang dari buffer LittleFS.
