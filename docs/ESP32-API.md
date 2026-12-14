# Kontrak integrasi ESP32 → CLARA

> ## ⚠ STATUS DOKUMEN: WARISAN (arsitektur lama — satu LAN, HTTP polling)
>
> Dokumen ini ditulis ketika backend, database, dan ESP berada di **satu LAN** dan perangkat
> menjangkau server lewat **HTTP polling**. Kondisi itu sudah tidak berlaku: server di rumah
> (CGNAT), alat di kampus lewat hotspot HP, sehingga tidak ada inbound HTTP ke ESP maupun ke
> server.
>
> **Kontrak pengganti: [RENCANA-ARSITEKTUR.md](RENCANA-ARSITEKTUR.md) §7** (topik MQTT,
> QoS, retain) dan **§8** (perintah + state machine). Isi dokumen ini disimpan karena masih
> berguna sebagai daftar parameter, satuan, dan aturan validasi yang **tetap berlaku** —
> bukan sebagai kontrak transport.
>
> Ringkasan pemetaan: lihat bagian **"Pemetaan ke kontrak MQTT"** di akhir dokumen.

## Persiapan

1. Jalankan backend. Gunakan IP LAN komputer sebagai base URL ESP32, misalnya `http://192.168.1.10:3001` (contoh, sesuaikan jaringan).
2. Atur `HOST=0.0.0.0` di `.env` agar backend menerima koneksi LAN.
3. Ambil token dari `data/device-token.txt`, atau tetapkan `DEVICE_TOKEN` di `.env` sebelum backend berjalan.
4. Sertakan header `Authorization: Bearer <token>` pada seluruh endpoint `/api/device/*`.
5. Sinkronkan jam ESP32 melalui NTP bila mengirim timestamp. Jika timestamp dihilangkan, server menggunakan waktu penerimaan.
6. Pilih sumber **Perangkat ESP32** pada Pengaturan website.

## Telemetri

`POST /api/device/telemetry`, Content-Type `application/json`:

```json
{
  "device_id": "CLARA-ESP32",
  "measurements": {
    "voltage": 5.02,
    "current": 1.1,
    "power": 5.522,
    "energy": 0.134,
    "presence": 1,
    "red": 235,
    "green": 48,
    "blue": 37,
    "grip_force": 2.4
  },
  "state": {
    "mode": "auto",
    "running": true,
    "phase": "Mencengkeram",
    "category": "Merah",
    "angles": [90, 65, 120, 90, 105, 70]
  }
}
```

Kirim hanya parameter yang benar-benar diukur. Nilai contoh di atas bukan hasil pengujian. `grip_force` dalam N membutuhkan kalibrasi; sensor yang belum dikalibrasi tidak boleh mengirim ADC mentah sebagai Newton. `energy` diintegrasikan firmware sebagai `sum(power_W * delta_seconds / 3600)`; dokumentasikan kebijakan resetnya.

`angles` berurutan kanal `[0,2,4,6,8,10]` merupakan sudut perintah; `null` jika belum diketahui. Kategori diterima API: `Merah`, `Kuning`, `Biru`, `Hijau`, `Hitam`, `Tidak dikenal`, atau `null`. Target pemilahan normal hanya Merah/Kuning/Biru; Hijau/Hitam/ambigu termasuk Unknown. String Indonesia dipertahankan untuk kompatibilitas data; UI menampilkan bahasa Inggris. Pembaruan direkomendasikan setiap 2 detik. Timestamp live harus berada dalam 60 detik dari jam server. Offline setelah 15 detik tanpa telemetri valid.

Mode juga menerima `gamepad`. Opsional, sertakan objek top-level `links` dalam telemetri:

```json
{"links":{"sensorStation":true,"espNow":true,"ps4":false,"gamepadSupported":true}}
```

Semua field links harus boolean. Field yang dihilangkan menjadi unknown (`null`), dan capability yang tidak dilaporkan menjadi false. UI tidak menganggap ESP-NOW/PS4 terhubung hanya karena HTTP robot online. Firmware robot menjadi gateway status ESP32 sensor station; jangan mengirim telemetri station sebagai heartbeat robot secara langsung. Lihat `docs/CONTROL-AND-SORTING.md`.

## Perintah

`GET /api/device/commands` mengembalikan array:

```json
[{ "id": 12, "type": "servo", "payload": { "channel": 0, "angle": 45 }, "timestamp": "2026-11-22T10:00:00.000Z" }]
```

Jenis perintah:

| type | payload | Perilaku yang harus diimplementasikan firmware |
|---|---|---|
| `start` | `{}` | Aktifkan otomatisasi hanya jika siap, mode auto, dan kalibrasi valid |
| `stop` | `{}` | Hentikan urutan proses sesuai strategi mekanis yang telah diuji |
| `mode` | `{"mode":"manual"}`, `{"mode":"auto"}`, atau `{"mode":"gamepad"}` | Ganti mode saat tidak menjalankan siklus; gamepad memerlukan capability dari telemetri |
| `servo` | `{"channel":0,"angle":45}` | Gerak non-blocking dalam batas sendi; hanya mode manual |
| `diagnostic` | `{"channel":0}` | Prosedur uji satu kanal dalam batas terkalibrasi; bukan sweep 0–180 tanpa verifikasi |

Perintah belum diakui akan dikirim ulang. **Firmware wajib deduplikasi berdasarkan `id`**; jangan mengulang gerakan ketika menerima ID yang sama. Backend menolak perintah baru selama ada perintah yang belum final. Firmware tetap harus memiliki penanganan lokal untuk penghentian atau gangguan.

## Konfirmasi hasil (ACK)

`POST /api/device/commands/12/ack`:

```json
{ "status": "completed", "message": "Gerakan kanal 0 selesai" }
```

Gunakan `failed` beserta penjelasan jika eksekusi gagal. ACK `completed` hanya setelah tindakan dilaksanakan, bukan saat baru menerima pesan. Kirim state terbaru melalui telemetri; backend tidak menganggap posisi fisik berubah hanya karena menerima ACK.

Status: `pending` → `dispatched` → `completed` / `failed`. Timeout 30 detik dihitung sejak pembuatan perintah. `start` mengonfirmasi aktivasi mode berjalan, bukan menunggu seluruh sesi otomatis selesai. Pengulangan ACK yang sama diterima tanpa membuat aktivitas baru. ACK terlambat setelah timeout ditolak (409).

## Pencatatan siklus

`POST /api/device/cycles`:

```json
 { "category": "Merah", "duration": 14.2, "status": "completed", "disposition": "sorted" }
```

Durasi dalam detik (0–3600), status `completed` atau `failed`. `disposition` adalah `sorted` (default untuk kompatibilitas) atau `rejected` untuk tray Unknown. Kirim satu kali per siklus; endpoint ini belum mempunyai ID siklus untuk deduplikasi retry. Tambahkan event ID persisten sebelum integrasi retry firmware.

## Rencana tujuan dan simulasi

- `GET /api/sorting-plan` (sesi pengguna): label tujuan `blue`, `red`, `yellow`, dan `unknownPolicy` (`hold`/`reject`).
- `POST /api/sorting-plan` (admin): menyimpan rencana saat seluruh sumber berhenti dan tidak ada perintah pending. Label maksimum 40 karakter. Ini **bukan konfigurasi pose firmware**.
- `POST /api/simulation/box` (admin, sumber simulator): `{"category":"Hitam"}` menentukan warna pada deteksi berikutnya. Enam kategori di atas diterima; satu antrean warna, pengiriman berikutnya mengganti antrean.
- Policy `hold`: simulator berhenti pada `Awaiting removal` sebelum mencengkeram. Operator mengangkat box lalu menekan restart sebagai konfirmasi; firmware fisik harus menggunakan sensor-clear sebelum rearm.
- Policy `reject`: simulator menyelesaikan gerakan contoh menuju tray reject dan mencatat `disposition: rejected`.

## Ruang lingkup implementasi perangkat

API siap menerima integrasi, tetapi firmware, sensor fisik dan kalibrasi belum dibuat. Arus INA226 bersama tidak dapat mengidentifikasi servo macet secara pasti. Pemantauan daya sendiri tidak mencegah brownout: kapasitas sumber, jalur daya, kapasitor, batas arus, serta logika firmware harus diuji.

---

## Pemetaan ke kontrak MQTT

Tabel ini memetakan setiap konsep di dokumen warisan ini ke kontrak baru
(`RENCANA-ARSITEKTUR.md`). Endpoint HTTP lama **tidak akan** tersedia setelah refactor;
yang dipertahankan adalah **isi dan aturannya**.

| Warisan (HTTP) | Pengganti (MQTT / Postgres) | Catatan |
|---|---|---|
| `POST /api/device/telemetry` | `clara/esp2/telemetry` (QoS 0, tanpa retain) | hanya V/I/P + run id; rate 1 Hz |
| `POST /api/device/telemetry` field `state` | `clara/esp2/status` (QoS 1, **retain**) | state machine + run + fw; LWT `offline` |
| field `links.*` (sensorStation/espNow/ps4) | `clara/esp2/station` (retain) | boolean dihapus → objek status sebenarnya |
| `GET /api/device/commands` (polling) | `clara/esp2/cmd` (QoS 1) | push, bukan poll; wajib ACK |
| `POST /api/control/jog` (keyboard hold-to-move) | `clara/esp2/jog` (QoS 0, tanpa retain) | jalur cepat `{j, d, t}`, watchdog 500 ms di ESP2 |
| `POST /api/device/commands/:id/ack` | `clara/esp2/ack` `{rid, ok, msg}` | `id` → `rid` (UUID), timeout 30 s tetap |
| dedupe berdasarkan `id` perintah | dedupe berdasarkan `rid` | perilaku sama: jangan ulang gerakan |
| `POST /api/device/cycles` (tanpa ID) | `clara/esp2/event` → `sorting_events` | **sekarang punya `event_id` UNIQUE** |
| `source: device / simulator / import` | `runs` + `simulator_mode` | impor historis tetap di `power_samples` dengan flag |
| `measurements(device_id, sensor_id, value, unit, timestamp)` | `zone_readings` (RGB/IR/clear) + `power_samples` (V/I/P) | bukan satu tabel generik lagi |

### Parameter dan satuan (tetap berlaku)

| `sensor_id` lama | Satuan | Kolom baru |
|---|---|---|
| `red`, `green`, `blue` | kanal mentah | `zone_readings.r/g/b` (+`clear`) |
| `presence` (0/1) | bool | `zone_readings.ir_triggered` |
| `voltage` | V | `power_samples.voltage` |
| `current` | A | `power_samples.current` |
| `power` | W | `power_samples.power_w` |
| `energy` | Wh | `runs.energy_wh` (diakumulasi per run) |
| `grip_force` | N | **belum ada kolom** — butuh sensor + kalibrasi; jangan dikarang |

### Aturan yang tetap dipertahankan

1. Kirim hanya parameter yang benar-benar diukur; jangan kirim ADC mentah sebagai Newton.
2. Timestamp live harus dekat dengan jam server — sekarang diperkuat: server menulis
   `received_at`, dan jam ESP hanya dipakai sebagai `device_ts` relatif.
3. Offline: dulu 15 s tanpa telemetri; sekarang retained `status` + LWT (lebih akurat).
4. ACK hanya setelah tindakan dilaksanakan; duplikat ACK diterima tanpa membuat aktivitas baru.
5. Perintah belum diakui dikirim ulang → firmware wajib idempoten (dulu `id`, sekarang `rid`).
6. Kategori: `Merah/Kuning/Biru/Hijau/Hitam/Tidak dikenal/null` — mapping ke
   `blue/red/yellow/unknown` dilakukan di backend, bukan di firmware.
