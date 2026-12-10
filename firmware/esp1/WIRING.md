# Wiring ESP1 — ESP32 DevKit (WROOM-32), bukan S3

## Kenapa wiring harus diubah

Kode versi ESP32-S3 memakai pin yang **tidak ada atau berbahaya** di ESP32 biasa.
Ini bukan soal selera, ada tiga masalah keras:

| Pin lama (S3) | Dipakai untuk | Masalah di ESP32 WROOM |
|---|---|---|
| GPIO **8** | I2C SDA | **Terpakai flash internal.** GPIO6–11 tersambung ke chip flash di modul. Memakainya membuat flash tidak terbaca → boot loop / crash. |
| GPIO **9** | I2C SCL | idem |
| GPIO **12** | IR lajur 1 | Strapping **MTDI**: menentukan tegangan flash saat boot. Pull-up dari `INPUT_PULLUP` bisa membuat modul gagal boot. |
| GPIO **15** | RFID SS | Strapping **MTDO** (kontrol log boot). Bisa jalan, tapi rawan. |
| GPIO **16, 17** | RFID SCK/MOSI | **Tidak diekspos** di DevKit 30-pin. Di WROVER, 16–17 dipakai PSRAM. |
| GPIO **5** | Tombol | Strapping, pull-up bawaan. Tombol ke GND akan menahannya LOW saat boot. |

Sumber: ESP32-WROOM-32 Datasheet §3.2 ("GPIO6–11 are connected to the integrated
SPI flash… cannot be used as regular GPIOs") dan ESP Hardware Design Guidelines
(strapping pins: GPIO0, GPIO2, GPIO5, MTDI, MTDO).

---

## Peta pin baru

| Fungsi | GPIO | Catatan |
|---|---|---|
| TCS34725 **SDA** | **21** | pin I2C bawaan ESP32 |
| TCS34725 **SCL** | **22** | pin I2C bawaan ESP32 |
| IR lajur **MERAH** | **32** | ADC1, aman, punya pull-up internal |
| IR lajur **KUNING** | **33** | ADC1, aman, punya pull-up internal |
| IR lajur **BIRU** | **25** | aman, punya pull-up internal |
| **LED** penerangan | **4** | PWM (ledc) |
| **Tombol** kalibrasi | **27** | ke GND, `INPUT_PULLUP` |
| RFID **SS** | **5** | VSPI default, strapping tapi aman sebagai output |
| RFID **SCK** | **18** | VSPI default |
| RFID **MISO** | **19** | VSPI default |
| RFID **MOSI** | **23** | VSPI default |
| RFID **RST** | **13** | bebas, bukan strapping |

Semua pin di atas **ada di DevKit 30-pin** dan tidak bertabrakan dengan
flash, PSRAM, UART0, atau pin input-only.

### Pin yang harus dihindari (jangan dipakai)

```
GPIO 6, 7, 8, 9, 10, 11   flash internal — HARAM
GPIO 34, 35, 36, 39       input-only, TIDAK punya pull-up internal
GPIO 0, 2, 12, 15         strapping — hindari kalau bisa
GPIO 1, 3                 UART0 (Serial) — dipakai untuk debug/flash
GPIO 16, 17               tidak ada di 30-pin; PSRAM di WROVER
```

---

## Diagram

```
                    ┌──────────────────────────┐
                    │   ESP32 DevKit (30 pin)  │
                    │                          │
   TCS34725         │                          │
   ┌────────┐       │                          │
   │ VIN ───┼───────┤ 3V3                      │
   │ GND ───┼───────┤ GND                      │
   │ SDA ───┼───────┤ GPIO21                   │
   │ SCL ───┼───────┤ GPIO22                   │
   └────────┘       │                          │
                    │                          │
   LED (penerangan) │                          │
   ──[220Ω]─────────┤ GPIO4                    │
   ─────────────────┤ GND                      │
                    │                          │
   Tombol           │                          │
   ──[tombol]───────┤ GPIO27                   │
   ─────────────────┤ GND                      │
                    │                          │
   IR MERAH         │                          │
   OUT ─────────────┤ GPIO32                   │
   VCC ─────────────┤ 3V3                      │
   GND ─────────────┤ GND                      │
                    │                          │
   IR KUNING        │                          │
   OUT ─────────────┤ GPIO33                   │
                    │                          │
   IR BIRU          │                          │
   OUT ─────────────┤ GPIO25                   │
                    │                          │
   RC522 (RFID)     │                          │
   ┌────────┐       │                          │
   │ 3.3V ──┼───────┤ 3V3   ← JANGAN 5V!       │
   │ GND ───┼───────┤ GND                      │
   │ SCK ───┼───────┤ GPIO18                   │
   │ MISO ──┼───────┤ GPIO19                   │
   │ MOSI ──┼───────┤ GPIO23                   │
   │ SDA ───┼───────┤ GPIO5   (SS/CS)          │
   │ RST ───┼───────┤ GPIO13                   │
   │ IRQ ───┼─── X   │ tidak dipakai            │
   └────────┘       │                          │
                    └──────────────────────────┘
```

### Catatan daya (penting)

- **RC522 hanya 3.3 V.** Memberinya 5 V merusak modulnya. Ini kesalahan paling
  sering pada proyek RFID.
- Tiga modul IR + RC522 + TCS34725 bisa menarik ~120 mA. Regulator 3.3 V di
  DevKit (AMS1117) mampu sampai ~600 mA, tapi panas. Kalau LED penerangan
  dinyalakan penuh (255), tambahkan catu 3.3 V eksternal atau turunkan
  `LED_DUTY`.
- **Jangan menaruh kabel I2C lebih dari ~30 cm** tanpa pull-up tambahan.
  TCS34725 punya pull-up 10 kΩ bawaan; kabel panjang membuat sinyal rusak dan
  pembacaan warna jadi acak.

---

## Daftar komponen

| Komponen | Jumlah | Catatan |
|---|---|---|
| ESP32 DevKit WROOM-32 | 1 | 30 atau 38 pin |
| TCS34725 | 1 | alamat I2C 0x29 |
| Modul IR obstacle (comparator) | 3 | keluaran digital |
| RC522 | 1 | **3.3 V** |
| LED putih + resistor 220 Ω | 1 | penerangan objek |
| Tombol push (momentary) | 1 | ke GND |
| Kartu RFID 13.56 MHz | 1+ | MIFARE Classic/Ultralight |

---

## Perakitan bertahap (jangan sekaligus)

Merakit semuanya lalu menyalakan membuat sulit tahu bagian mana yang salah.
Urutan yang disarankan, tiap langkah diuji sendiri:

1. **ESP32 saja** → upload blink ke GPIO4. Pastikan bisa flash.
2. **+ TCS34725** → buka Serial Monitor 115200, harus muncul "Sensor OK" dan
   nilai R/G/B berubah saat objek diganti.
3. **+ 3 IR** → halangi tiap sensor, angka `M= / K= / B=` harus bertambah satu.
4. **+ RC522** → tap kartu, UID muncul di Serial.
5. **+ WiFi** → firmware mencetak IP dan waktu NTP.
6. **+ MQTT** → cek `/api/health` di web: `mqtt: connected`, lalu tap kartu dan
   lihat barisnya muncul di halaman RFID.

Kalau langkah 3 gagal padahal langkah 2 jalan, masalahnya di IR — bukan di I2C.
Ini yang membuat perakitan bertahap sepadan waktunya.
