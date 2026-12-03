# Kontrak integrasi ESP32 → CLARA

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
