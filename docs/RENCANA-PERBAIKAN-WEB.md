# CLARA — Rencana Perbaikan Web

Status: **rencana, belum dieksekusi.** Tidak ada kode yang diubah oleh dokumen ini.
Konteks arsitektur: **[RENCANA-ARSITEKTUR.md](RENCANA-ARSITEKTUR.md)**.

Tanggal: 9 Desember 2026.

---

## 0. Kesimpulan di depan

Web yang ada **tidak perlu dibangun ulang**. Yang salah bukan UI-nya, tapi asumsinya:
kode ini ditulis untuk "semua di satu LAN, perangkat polling HTTP, database file lokal".
Sekarang server di rumah, alat di kampus, lewat hotspot HP. Jadi yang diganti adalah
**lapisan transport dan data**, bukan halaman.

Yang dipertahankan: seluruh 14 halaman, portal, tema, sesi, role, export/import, laporan PDF,
simulator. Yang diganti: cara perangkat bicara, skema database, dan tiga hal yang menghalangi
deploy publik.

Tiga temuan yang **wajib** dibereskan sebelum ada yang bisa mengakses domain dari internet
(bukan opsional, bukan "nanti"):

| # | Temuan | Lokasi | Akibat |
|---|---|---|---|
| 1 | Origin allowlist hardcoded | `server/index.mjs:26-30` | POST dari domain publik → 403 |
| 2 | Cookie `sameSite:'strict'` tanpa `secure` | `server/index.mjs:75` | cross-origin: sesi tidak jalan |
| 3 | Password default tampil di UI login | `src/main.tsx:484,487` | kredensial admin publik |

---

## 1. Inventaris yang ada sekarang (diukur, bukan ditebak)

Struktur:

```text
src/            2.934 baris TS/TSX
  main.tsx      2.161   ← 14 route + 12 komponen halaman
  portal.tsx      442   ← portal 4 kartu
  robot.tsx       185   ← control room (mode, joint, start/stop)
  features.tsx    100   ← riwayat/notifikasi/akun
  api.ts           13   ← satu-satunya lapisan HTTP (fetch `/api...`)
  types.ts         20   ← tipe Dashboard/History/Command
server/           3 file .mjs
  index.mjs       391   ← Express 5, semua route, simulator tick 2 s
  db.mjs           30   ← skema SQLite + seed 2 akun
  domain.mjs            ← METRICS, PERIODS, BOX_COLORS, validasi
tests/            8 tes backend + 2 spec browser (Playwright)
```

Route frontend (14): `/dashboard`, `/operations`, `/monitoring`, `/monitoring/:section`,
`/control`, `/diagnostics`, `/history`, `/data`, `/reports`, `/settings`, `/account`,
`/notifications`, `/cycles`.

Endpoint backend (25 di `/api/*`): health, login, me, account×2, notifications×2, cycles, logout,
history, dashboard, sorting-plan×2, simulation/box, source, commands, reports, export,
import/template, import/preview, import/commit, device/telemetry, device/commands,
device/commands/:id/ack, device/cycles.

Data mengalir: simulator tick 2 detik → tabel `measurements` → `/api/dashboard` → React polling
2 detik (`src/main.tsx:2024`).

---

## 2. Yang dipertahankan (jangan disentuh)

Ini sudah layak dan menghemat berhari-hari kerja:

1. **Portal + ModuleShell** (`portal.tsx`, `main.tsx`) — 4 kartu, sidebar per modul, breadcrumb.
2. **Sesi cookie HttpOnly** + role admin/pengamat + penolakan di backend (bukan hanya UI).
3. **`src/api.ts`** — satu lapisan HTTP, semua halaman lewat situ. Kalau bentuk respons dijaga,
   halaman tidak perlu diubah.
4. **Export CSV** (`csvCell` sudah anti formula-injection), **template/import XLSX** dengan
   validasi + preview + transaksi + dedupe.
5. **Laporan** dengan CSS cetak → Save as PDF browser.
6. **Historis 1/3/7/14/30 hari** + agregasi bucket ~500 titik.
7. **Notifikasi** (warning/error, status dibaca per user).
8. **Simulator** — berlabel jelas, berguna untuk demo tanpa hardware.
9. **Tema terang/gelap** yang sudah diterapkan sebelum React mount (tidak ada flash).
10. **Domain constants** (`METRICS`, `BOX_COLORS`, validasi) — pindahkan isinya ke Postgres,
    jangan ditulis ulang.

---

## 3. Yang diganti, dan kenapa

| Sekarang | Menjadi | Alasan |
|---|---|---|
| `GET /api/device/commands` polling 2 s | MQTT `clara/esp2/cmd` + `ack` | polling butuh inbound HTTP; di WAN mustahil |
| `POST /api/device/telemetry` | MQTT `clara/esp2/telemetry` + `status` | idem; retained status lebih jujur daripada "online 15 s" |
| `POST /api/device/cycles` (tanpa ID) | `sorting_events` dengan `event_id` UNIQUE | retry firmware menggandakan siklus |
| Tabel `measurements` generik | `runs`, `zone_readings`, `power_samples`, `sorting_events` | satu tabel semua sensor = sparse, tak bisa constraint |
| SQLite `node:sqlite` | PostgreSQL (`pg`) | collector + web menulis bersamaan; laporan butuh SQL lebih kaya |
| Mode Manual per-joint dari browser | mode `calibrate` berbasis perintah | teleoperation realtime lewat WAN 100–300 ms tidak layak |
| Origin allowlist literal | dari env `ALLOWED_ORIGINS` | domain publik |
| Cookie `sameSite:'strict'` | `secure` + `sameSite` sesuai topologi | HTTPS + cross-origin |
| Password default di menu login | dihapus | kredensial admin publik |
| `README` Node 24 | Node 22.x (terverifikasi jalan) | server v22.23.2 |

---

## 4. Fase pengerjaan

Setiap fase punya **bukti selesai** yang bisa diperiksa, bukan "sudah dikerjakan".

### Fase A — Portal tetap hidup setelah pindah database (½–1 hari)

1. `docker-compose.yml` Postgres 17 + volume, `max_connections 30`, `shared_buffers 128MB`,
   RAM limit 512 MB, port 5432 **tidak** di-publish ke host.
2. `server/db/pool.mjs` (`pg.Pool`) + `server/db/migrations/001_init.sql` = DDL
   `RENCANA-ARSITEKTUR.md` §6.
3. Ganti seluruh `db.prepare(...)` di `index.mjs` jadi query `pg` — namespakai modul
   `server/db/queries.mjs`, jangan sebar SQL di route.
4. `/api/dashboard`, `/api/history`, `/api/cycles`, `/api/reports` membaca skema baru.
5. Simulator menulis ke jalur yang **sama** dengan collector (bukan bypass), supaya jalur
   data yang diuji = jalur data produksi.

Bukti: `npm test` lulus; `/dashboard` menampilkan data hasil simulator yang tersimpan di Postgres;
`psql` menunjukkan baris di `sorting_events` + `power_samples`.

### Fase B — Backend jadi jembatan MQTT (1 hari, tanpa hardware)

1. `server/mqtt/client.mjs`: satu koneksi, reconnect dengan backoff eksponensial, keepalive 30 s.
2. `server/mqtt/collector.mjs`: subscribe `clara/+/event|telemetry|status|ack`; buffer di memori;
   flush tiap 1 s atau 500 baris; `INSERT ... ON CONFLICT (event_id) DO NOTHING`.
3. `POST /api/commands` → `INSERT commands(rid)` → publish `clara/esp2/cmd`.
4. Subscribe `clara/esp2/ack` → update `commands.status`, `acked_at`. Timeout 30 s → `timeout`.
5. `GET /api/dashboard` membaca state dari **retained** `clara/esp2/status`, bukan menebak
   dari `lastSeen`.
6. Health endpoint melaporkan `{db: bool, mqtt: bool, queue: int}`.

Bukti: `npx mqtt pub` (atau `mosquitto_pub`) mengirim event palsu → muncul di DB dan dashboard;
`POST /api/commands` mengubah `commands.status` dari `pending`→`dispatched`→`completed` saat ACK
palsu dikirim.

### Fase C — Halaman Control jujur (½ hari)

1. `src/robot.tsx`: ganti tab Manual per-joint dengan panel **Supervisor**
   (Arm / Start / Pause / Stop / Home / Mode) yang membaca state retained.
2. Tombol di-disable sesuai state (`ARMED` untuk start, `RUNNING` untuk pause/stop, dst),
   plus indikator `pending/dispatched/failed` per perintah dari `commands`.
3. Joint control hanya tampil di mode `calibrate`, satu tombol per joint yang mengirim
   `increment`, dengan label jelas "bukan joystick realtime".
4. Hapus klaim apa pun yang belum ada firmware-nya (PS4 mapping, digital twin, sudut terukur).

Bukti: matikan broker → tombol memberi status `failed`/`timeout`, bukan "berhasil".

### Fase D — Aman untuk domain publik (½ hari)

1. `ALLOWED_ORIGINS` dari env; tolak POST dari origin lain.
2. Cookie: `secure: true`, `sameSite: 'lax'`, plus `Path=/`.
3. Hapus `<code>admin / ClaraAdmin2026!</code>` dari login UI; pindahkan ke README bagian
   pengembangan lokal saja.
4. Rate limit endpoint `POST /api/commands` dan `/api/login` (sudah ada percobaan login 15/10 mnt,
   tambahkan untuk command).
5. `helmet`-style header: CSP, `X-Frame-Options`, `Referrer-Policy`. `X-Content-Type-Options`
   sudah ada.
6. Hapus `.env.example` `DATABASE_PATH`; ganti `DATABASE_URL`, `MQTT_URL`, `ALLOWED_ORIGINS`.

Bukti: request dari origin asing → 403; cookie punya `Secure`; `grep -r ClaraAdmin2026 src/`
kosong.

### Fase E — Simulator jadi mode demo yang sah (½ hari)

1. Label "Simulation — not hardware data" di setiap angka yang berasal dari simulator
   (sebagian sudah ada; lengkapi di halaman Reports dan Export).
2. Simulator mengikuti state machine dan perintah baru (arm/start/pause/stop).
3. Fitur "inject box" dipertahankan — itu bagus untuk demo.

Bukti: demo tanpa hardware bisa menjalankan satu sesi `run` penuh dengan angka yang konsisten.

### Fase F — Deploy (½ hari)

1. `npm run build` → `dist/` disajikan Express. **Satu origin** (default).
2. cloudflared: `clara.<domain>` → `:3001`, `api.<domain>` → `:3001`,
   `mqtt.<domain>` → mosquitto WS `:9001`.
3. Kalau tetap mau Cloudflare Pages: `functions/api/[[path]].js` forward ke `https://api.<domain>`
   (lihat `RENCANA-ARSITEKTUR.md` §12 B) + Cloudflare Access di depan Pages project.
4. Pin Node via `.nvmrc` (22.x) kalau build di CI.

Bukti: buka dari jaringan luar rumah (hotspot HP), login, lihat data, kirim perintah.

---

## 5. Yang perlu diputuskan sebelum Fase C ditulis

Ini pertanyaan desain yang mengubah banyak kode, jadi jawabannya harus jelas dulu:

1. **Manual joint control**: dihapus total, atau dipindah ke mode `calibrate` (perintah
   inkremental yang di-queue)? Default rencana: pindah ke `calibrate`.
2. **PS4 / Gamepad**: `.ino` lama belum ada, jadi UI sekarang menjanjikan sesuatu yang belum ada
   firmware-nya. Dipertahankan sebagai "preview, tidak mengirim perintah" atau dihapus?
3. **Job queue** ("sortir 20 objek lalu berhenti"): perlu atau tidak? Kalau perlu, `commands`
   dapat tipe `job` dan ESP2 yang menghitung.
4. **Halaman baru "Runs"**: daftar sesi 3–4 jam dengan ringkasan (objek, akurasi, Wh, gagal).
   Ini yang paling mungkin diminta dosen. Tambah atau cukup filter di `/cycles`?

---

## 6. Yang tidak akan dibuat (dan alasannya ditulis di laporan)

- **Teleoperation realtime** (slider servo streaming). WAN 100–300 ms + jitter + kemungkinan
  putus. Kalau dipaksa, hasilnya slider bergerak tanpa lengan bergerak.
- **Broker MQTT di browser** sebagai default. Kredensial di bundle JS = siapa pun bisa
  menggerakkan lengan. Kalau benar-benar perlu, pakai token 5 menit + ACL publish-only.
- **Digital twin / pembacaan encoder** yang tidak ada sensornya.
- **Notifikasi push/email** — di luar lingkup UAS.
- **Multi-tenant / banyak akun** — cukup admin + pengamat.

---

## 7. Urutan kalau waktunya mepet

Kalau tinggal beberapa hari, kerjakan dengan urutan ini (yang pertama paling menentukan nilai):

1. Fase D nomor 1–3 (origin, cookie, password) — tanpa ini demo publik berbahaya.
2. Fase A (Postgres) — supaya data 3–4 jam tidak hilang dan laporan bisa dibuat.
3. Fase B (MQTT) — tanpa ini perangkat di kampus tidak akan pernah terhubung.
4. Fase C (Control jujur) — supaya tombol tidak berbohong saat sidang.
5. Fase E, F.

Kalau MQTT belum siap saat sidang: **tetap pakai simulator** untuk demo UI, dan jelaskan
batasannya. Lebih baik daripada tombol "Start" yang tidak melakukan apa pun pada hardware.

---

## 8. Risiko teknis yang spesifik ke kode ini

1. **`express@5` + `app.get('/{*splat}')`** — sintaks wildcard Express 5. Kalau upgrade/downgrade
   Express, SPA fallback rusak dan deep link 404. Semua route `/monitoring/:section` dkk
   bergantung pada fallback ini.
2. **`node:sqlite` masih experimental** di v22.23.2 (`ExperimentalWarning`). Jalan, tapi jangan
   dipakai untuk data yang dinilai. Pindah ke `pg` menghilangkan ini sekaligus.
3. **Polling 2 detik di `main.tsx:2024`** — setiap halaman memanggil `/api/dashboard` penuh.
   Setelah MQTT, ganti dengan satu WebSocket/SSE atau turunkan frekuensi; sekarang itu
   ~1.800 request/jam per tab yang terbuka.
4. **`previews` di memori** (`index.mjs:223`) — import XLSX preview hilang kalau server restart.
   Bukan bug, tapi harus disebut di UI (sudah: "Preview expired. Upload the file again.").
5. **Simulator menulis `measurements` dengan `INSERT OR IGNORE`** — pindah ke Postgres harus
   jadi `ON CONFLICT DO NOTHING`, jangan `ON CONFLICT DO UPDATE` (bisa menimpa data impor).
6. **Zona waktu**: `timestamp` disimpan ISO UTC, UI memakai `toLocaleString('en-GB')`. Setelah
   pindah `TIMESTAMPTZ`, pastikan `pg` tidak menggeser offset dua kali.

---

## 9. Peta file → pekerjaan

```text
server/
  index.mjs              dipecah: route tetap, SQL keluar ke queries.mjs
  db.mjs                 → db/pool.mjs + db/migrations/001_init.sql
  domain.mjs             tetap (konstanta + validasi), tambah validasi event MQTT
  mqtt/client.mjs        BARU  koneksi, reconnect backoff, publish cmd
  mqtt/collector.mjs     BARU  subscribe + buffer + batch insert
  mqtt/commands.mjs      BARU  rid lifecycle, timeout 30 s
  simulator.mjs          DIPISAH dari index.mjs, menulis lewat collector
src/
  api.ts                 tetap (mungkin tambah helper untuk status perintah)
  robot.tsx              DIGANTI  Supervisor + mode calibrate
  main.tsx               route tetap; hapus kredensial di login; polling dikurangi
  portal.tsx             tetap
  types.ts               tambah Run, SortingEvent, DeviceStatus
docs/
  ESP32-API.md           jadi legacy (banner + tabel pemetaan ke kontrak MQTT)
  CONTROL-AND-SORTING.md penomoran ESP diperbaiki, transport diperbarui
.env.example             DATABASE_URL, MQTT_URL, ALLOWED_ORIGINS, tanpa DATABASE_PATH
README.md                Node 22.x, tautan rencana, catatan deploy
docker-compose.yml       postgres + mosquitto + backend + cloudflared
```

---

## 10. Definisi selesai (untuk laporan)

Web bisa dinyatakan selesai kalau semua ini benar, dan masing-masing bisa ditunjukkan:

1. Dari hotspot HP di kampus, `https://clara.<domain>` bisa login dan menampilkan data.
2. Satu sesi 3–4 jam menghasilkan satu baris `runs` dengan `total_ok`, `total_fail`,
   `energy_wh` yang cocok dengan hitungan manual.
3. Tombol Arm/Start/Stop memberi status `pending→dispatched→completed` atau `timeout`,
   tidak pernah "berhasil" tanpa ACK.
4. Cabut internet 30 detik: alat tetap memilah, dan setelah tersambung data yang tertunda
   masuk DB tanpa duplikat (`event_id` UNIQUE terbukti).
5. `grep -r "ClaraAdmin2026" src/` kosong; login dari origin asing 403.
6. `npm test` dan `npm run build` lulus; 8 tes backend + 2 spec browser tidak dilewati
   dengan cara dihapus.
