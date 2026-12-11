# Firmware ESP1 — cara build dan upload

Stasiun penghitung lajur: 3× IR lajur + 1× RC522 RFID (opt-in).

Sensor warna TCS34725 **sudah dipindah ke ESP2**; kodenya diarsipkan di
`firmware/tcs-backup/`.
Target board: **ESP32 DevKit WROOM-32** (bukan S3).

**Wiring wajib dibaca lebih dulu: [WIRING.md](WIRING.md).** Peta pin di kode ini
berbeda dari versi S3, dan dua pin versi lama (GPIO 8 & 9) akan membuat ESP32
biasa gagal boot karena terpakai flash internal.

---

## 1. Persiapan sekali saja

### Arduino IDE
1. Board manager → pasang **esp32 by Espressif** (diuji dengan 3.3.12).
2. Library manager → pasang:
   - ~~`Adafruit TCS34725`~~ — tidak dipakai lagi di board ini
   - `MFRC522` (1.4.12)
   - `Adafruit BusIO` (terpasang otomatis)
3. Board: **ESP32 Dev Module**. Flash size 4 MB, partition default.

Tidak perlu library MQTT tambahan: firmware memakai `mqtt_client.h` dari
ESP-IDF yang sudah ada di dalam core ESP32.

### Arduino CLI (kalau lebih suka terminal)

```bash
arduino-cli core install esp32:esp32
arduino-cli lib install "MFRC522"

# kompilasi
cd firmware
arduino-cli compile --fqbn esp32:esp32:esp32 esp1

# upload (ganti /dev/ttyUSB0 sesuai port lo)
arduino-cli upload -p /dev/ttyUSB0 --fqbn esp32:esp32:esp32 esp1
```

---

## 2. Isi kredensial

```bash
cd firmware/esp1
cp secrets.h.example secrets.h
```

Lalu edit `secrets.h`:

```c
#define WIFI_SSID "nama-hotspot"
#define WIFI_PASS "kata-sandi"
#define MQTT_USER "esp1"
#define MQTT_PASS "..."   // dari server:
```

Ambil kata sandi broker dari server (jangan pakai akun `backend`):

```bash
cd ~/CLARA-IOT/deploy/mqtt && grep ESP1 .secrets.txt
```

`secrets.h` **tidak di-commit** — sudah masuk `.gitignore`.

---

## 3. Yang dicetak di Serial Monitor (115200)

Saat boot:

```text
=== CLARA ESP1 (ESP32 WROOM) ===
[wifi] menyambung ke <ssid>....
[wifi] IP 192.168.x.x, RSSI -58 dBm
[ntp] waktu tersinkron
[rfid] RC522 OK (0x92)
[kal] data kalibrasi dimuat dari NVS
[mqtt] tersambung
[sys] heap 277492 B, siap
```

Saat ada objek:

```text
[kirim] MERAH rgb(210,40,55)
```

Saat tap kartu:

```text
[rfid] AA:BB:CC:DD
[rfid] verdict rid=1 → diterima
```

Tiap 10 detik (untuk memantau RAM):

```text
[sys] heap 271320 B, mqtt ON, wifi -58 dBm
```

**Perhatikan angka `heap`.** Kalau turun terus dari 277 kB ke bawah 100 kB
selama berjam-jam, ada kebocoran memori dan harus diselidiki.

---

## 4. Kalibrasi

Kalibrasi putih wajib sekali per alat (dan setiap kali lampu/penerangan berubah).

- **Otomatis saat pertama boot** (belum ada data di NVS), atau
- **Tekan tombol saat boot** (GPIO27 ke GND), atau
- **Kirim perintah** dari server: `{"cmd":"calibrate"}` ke `clara/esp1/cmd`

Saat dimulai, firmware memberi jeda 5 detik lalu membaca kertas putih 10 kali.
Hasilnya disimpan di NVS, jadi tidak hilang saat listrik mati.

---

## 5. Perilaku saat jaringan bermasalah

Ini bagian yang paling sering ditanyakan, dan sengaja dibuat begini:

| Kejadian | Yang terjadi |
|---|---|
| WiFi putus | Pembacaan tetap jalan, hitungan IR tetap jalan (interrupt), data masuk buffer LittleFS |
| MQTT putus, WiFi hidup | Sama — masuk buffer, dikirim ulang setelah tersambung |
| NTP gagal saat boot | Data **tidak dikirim** (tidak punya waktu yang benar). Cek Serial, biasanya DNS |
| Buffer penuh (>200 entri) | Entri tertua dibuang, supaya flash tidak penuh |
| Server menolak timestamp | Hanya kalau > 10 menit **di masa depan** (jam salah) atau > 7 hari ke belakang |

Buffer mengirim ulang maksimal 20 entri per putaran, supaya koneksi baru tidak
langsung dihujani ratusan publish.

---

## 6. Yang belum diukur (harus dilakukan saat board ada)

Angka RAM di dokumen ini **belum diukur di board lo**, hanya hasil kompilasi
(50.188 byte variabel global) dan perkiraan. Yang perlu dicatat saat uji nyata:

- [ ] `heap` saat idle dengan MQTT tersambung
- [ ] `heap` setelah 100 tap RFID (deteksi kebocoran)
- [ ] latensi tap → verdict (target < 1 detik di WiFi kampus)
- [ ] perilaku saat hotspot HP sleep / ganti channel
- [ ] apakah akurasi warna cukup dengan `LED_DUTY 255` atau perlu diturunkan

Hasil kompilasi terakhir (terukur, dengan verifikasi TLS aktif):

```text
Sketch uses 1180785 bytes (90%) of program storage space. Maximum is 1310720 bytes.
Global variables use 50196 bytes (15%) of dynamic memory, leaving 277484 bytes
for local variables. Maximum is 327680 bytes.
```

90% flash itu tinggi, dan penyebabnya TLS untuk `wss://` — certificate bundle
saja menyumbang sekitar 70 KB. Masih muat (sisa ~130 KB), tapi jangan menambah
library besar tanpa memeriksa ulang ukurannya.

---

## 7. Kalau ada masalah

| Gejala | Penyebab paling sering |
|---|---|
| Boot loop / crash berulang | I2C di GPIO 8/9 (pin flash). Pindah ke 21/22 |
| `fatal error: secrets.h: No such file` | Belum `cp secrets.h.example secrets.h` |
| `No server verification option set in esp_tls_cfg_t` | `cfg.broker.verification.crt_bundle_attach` belum diset — lihat di bawah |
| `[tcs] sensor tidak terdeteksi` | SDA/SCL tertukar, atau tidak ada pull-up |
| `[rfid] RC522 tidak terdeteksi` | Modul diberi 5 V (rusak), atau MISO/MOSI tertukar |
| `[mqtt] terputus` berulang | Kata sandi salah, ACL menolak topik, atau TLS gagal |
| Hitungan IR tidak naik | `IR_AKTIF_LOW` terbalik — ubah ke `false` |
| Data tidak muncul di web | Cek `heap`; kalau 0, NTP gagal dan data ditahan |

### Error TLS saat konek wss://

```text
E esp-tls-mbedtls: No server verification option set in esp_tls_cfg_t structure
E esp-tls-mbedtls: Failed to set client configurations (ESP_ERR_MBEDTLS_SSL_SETUP_FAILED)
E transport_ws: Error connecting to host mqtt.farelfirdaus.site:443
```

Artinya: `wss://` **wajib** punya salah satu opsi verifikasi. Tanpa itu esp-tls
menolak membuat koneksi — bukan peringatan, koneksi tidak pernah terbentuk.

Firmware ini memakai:

```cpp
cfg.broker.verification.crt_bundle_attach = esp_crt_bundle_attach;
```

dengan `#include "esp_crt_bundle.h"`. Root CA yang dipakai sertifikat Cloudflare
(`GTS Root R4`, Google Trust Services) **ada di dalam bundle** bawaan core, jadi
verifikasi berhasil tanpa menempel PEM manual.

Konsekuensinya: bundle menambah sekitar 70 KB ke ukuran firmware — flash naik
dari 84% ke 90%. Masih muat, tapi jangan menambah library besar lagi.

Alternatif yang lebih hemat flash: tempel satu root CA sebagai PEM dengan
`cfg.broker.verification.certificate = root_pem;`. Lebih kecil (~1,4 KB), tapi
harus diperbarui manual kalau CA-nya berganti. Bundle dipilih karena ikut
terbarui bersama core.


