# Backup kode TCS34725 (sensor warna)

Kode sensor warna dipindahkan dari **ESP1** ke **ESP2**. Isi folder ini adalah
salinan utuh logika TCS dari `firmware/esp1/esp1.ino` sebelum dihapus.

| File | Isi |
|---|---|
| `tcs34725-module.ino.txt` | Seluruh fungsi TCS, siap disalin ke ESP2 |

Akhiran `.txt` dipakai dengan sengaja supaya `arduino-cli` tidak ikut
mengompilasi file ini sebagai sketch.

---

## Konstanta yang WAJIB disalin ke ESP2

Fungsi `namaWarna()` memakai makro dari `config.h` ESP1. Tanpa ini, kode tidak
akan ter-compile.

```c
// Pin I2C (sesuaikan dengan pin ESP2, jangan salin buta)
#define PIN_I2C_SDA 21
#define PIN_I2C_SCL 22

// Batas hue (derajat) untuk 11 kelas
#define H_PINK_KE_MERAH   325
#define H_MERAH_KE_ORANYE  15
#define H_ORANYE_KE_KUNING 50
#define H_KUNING_KE_HIJAU  72
#define H_HIJAU_KE_CYAN   160
#define H_CYAN_KE_BIRU    200
#define H_BIRU_KE_UNGU    270
#define H_UNGU_KE_PINK    310

// Batas warna netral (skala linear, setelah normalisasi putih)
#define V_HITAM 0.09
#define S_ABU   0.12
#define V_PUTIH 0.60
```

---

## Yang perlu diperhatikan saat memindahkan

### 1. Lampu penerangan objek

`PIN_LED` (GPIO 4 di ESP1, PWM) **tidak ikut** ke ESP2. Lampu ini menyorot objek
supaya sensor bisa membacanya.

Kalau sensor pindah tapi lampunya tetap di ESP1, objek akan gelap dan
auto-exposure akan mentok di tingkat tertinggi (gejala yang sudah pernah
terjadi: 229 dari 236 pembacaan berhenti di `exposure=4`). Pindahkan lampu
bersama sensornya, atau sediakan penerangan tetap.

### 2. Tombol kalibrasi

`PIN_BTN` (GPIO 27) tetap di ESP1. Kalau tetap ingin bisa memicu kalibrasi dari
tombol, tambahkan tombol serupa di ESP2 dan panggil `kalibrasi()`.

Alternatif: picu lewat perintah MQTT.

### 3. Kalibrasi putih adalah syarat mutlak

Tanpa `kalibrasi()`, `wR/wG/wB` bernilai 1 dan semua pembacaan akan miring.
Kalibrasi disimpan di NVS namespace `kal2`, jadi hanya perlu sekali per board.

Langkahnya: nyalakan lampu, tempel kertas putih ke sensor, panggil
`kalibrasi()`, tunggu 5 detik.

### 4. Klasifikasi memakai nilai LINEAR, bukan byte

```c
namaWarna(r / wR, g / wG, b / wB, h, s, v)   // BENAR
namaWarna(R, G, B, h, s, v)                  // SALAH — R/G/B sudah kena gamma
```

`keByte()` menerapkan gamma 1/2.2 hanya untuk ditampilkan/dikirim. Memakai byte
untuk klasifikasi menggeser hue dan membuat batas biru/ungu meleset.

---

## Format telemetri yang diharapkan server

ESP2 mengirim ke `clara/esp2/telemetry` (bukan `clara/esp1/telemetry`):

```json
{
  "device_id": "CLARA-ESP2",
  "ts": 1796950000000,
  "r": 143, "g": 131, "b": 161,
  "color_raw": "BIRU",
  "exposure": 4
}
```

Field `counts` **tidak boleh** dikirim dari ESP2 — itu milik ESP1 (hitungan lajur
IR). Kalau ikut terkirim, server akan menyimpannya sebagai hitungan lajur ESP2
dan grafik lajur jadi kacau.

---

## Riwayat data warna setelah pemindahan

Baris `detections` yang sudah ada (319 baris, 12-07 s/d 12-11) tetap tersimpan.
Setelah ESP1 berhenti mengirim warna, tidak ada baris baru sampai ESP2 mulai
mengirim. Halaman warna akan menampilkan data lama dengan label umur — itu
bukan kerusakan, hanya belum ada sumber baru.

---

## Status di ESP1 setelah pemindahan

Firmware ESP1 sekarang hanya:

- 3× IR lajur (R/G/B) — hitungan objek
- RC522 RFID — mati secara default, nyala lewat `{"cmd":"rfid","on":true}`

Telemetri ESP1 berubah jadi **hanya hitungan lajur**:

```json
{"device_id":"CLARA-ESP1","ts":1796950000000,"counts":{"r":9,"g":0,"b":9}}
```

Tanpa `r`/`g`/`b`/`color_raw`. Server sudah disesuaikan untuk menerima payload
seperti ini — kalau tidak, seluruh telemetri ESP1 akan ditolak karena field
warna wajib.
