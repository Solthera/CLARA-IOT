// ── Konfigurasi pin ESP1 — ESP32 DevKit (WROOM-32) ──────────────────────────
// PENTING: peta pin ini BUKAN hasil menyalin dari versi ESP32-S3.
// Di ESP32 biasa, GPIO6–GPIO11 tersambung ke chip flash internal dan tidak
// boleh dipakai; GPIO34–39 hanya bisa input dan tanpa pull-up internal;
// GPIO0/2/5/12/15 adalah strapping pin yang menentukan mode boot.
//
// Setiap pin di bawah sudah diperiksa terhadap tiga batasan itu.
// Alasan lengkap: WIRING.md
#pragma once

// ── I2C (TCS34725) ──────────────────────────────────────────────────────────
// 21/22 adalah pin I2C bawaan ESP32. GPIO8/9 (dipakai di versi S3) HARAM di
// sini karena terhubung ke flash.
#define PIN_I2C_SDA 21
#define PIN_I2C_SCL 22

// ── Sensor IR per lajur keluaran ────────────────────────────────────────────
// Tiga lajur mengikuti kanal RGB: lajur 1 = R, lajur 2 = G, lajur 3 = B.
// Semua punya pull-up internal dan bukan strapping pin.
#define PIN_IR_R 32
#define PIN_IR_G 33
#define PIN_IR_B 25

// ── LED penerangan objek (PWM) ──────────────────────────────────────────────
#define PIN_LED 4
#define LED_DUTY 255 // 0 = mati, 255 = penuh

// ── Tombol kalibrasi ulang (ke GND) ─────────────────────────────────────────
// GPIO27 bebas dari strapping; tombol yang menahan pin LOW saat boot pada
// strapping pin bisa membuat ESP gagal masuk mode normal.
#define PIN_BTN 27

// ── RFID RC522 (SPI) ────────────────────────────────────────────────────────
// Pin VSPI bawaan. RST sengaja di 13 (bebas), bukan 15 (strapping MTDO).
#define PIN_RFID_SS 5
#define PIN_RFID_SCK 18
#define PIN_RFID_MISO 19
#define PIN_RFID_MOSI 23
#define PIN_RFID_RST 13

// ── Perilaku sensor ─────────────────────────────────────────────────────────
#define IR_AKTIF_LOW true // modul IR memberi LOW saat ada objek
#define IR_DEBOUNCE_MS 150
#define RFID_JEDA_MS 2000 // kartu sama diabaikan selama ini

// RFID (RC522) MATI secara default.
// Alasannya: modul yang tidak terpasang/bermasalah membuat SPI dipakai terus
// dan pembacaan kartu gagal berulang-ulang, sementara fitur ini belum dipakai
// di alur sortir. Nyalakan lewat perintah MQTT:
//   {"cmd":"rfid","on":true}   /  {"cmd":"rfid","on":false}
// Pilihannya disimpan di NVS, jadi bertahan setelah reboot.
#define RFID_AKTIF_DEFAULT 0

// Batas hue (derajat) untuk klasifikasi 11 kelas.
#define H_PINK_KE_MERAH 325
#define H_MERAH_KE_ORANYE 15
#define H_ORANYE_KE_KUNING 50
#define H_KUNING_KE_HIJAU 72
#define H_HIJAU_KE_CYAN 160
#define H_CYAN_KE_BIRU 200
#define H_BIRU_KE_UNGU 270
#define H_UNGU_KE_PINK 310

// Batas warna netral (skala linear, setelah normalisasi putih).
#define V_HITAM 0.09
#define S_ABU 0.12
#define V_PUTIH 0.60

// ── Jaringan & broker ───────────────────────────────────────────────────────
#define DEVICE_ID "CLARA-ESP1"
#define NTP_SERVER_1 "pool.ntp.org"
#define NTP_SERVER_2 "time.google.com"
#define TZ_OFFSET_SEC (7 * 3600) // WIB = UTC+7
#define TZ_DST_OFFSET_SEC 0

// Broker diakses lewat Cloudflare Tunnel, jadi WAJIB wss:// di port 443.
// Port 1883 tidak bisa: jaringan kampus memblokir, dan CF Tunnel gratis hanya
// meneruskan HTTP/WebSocket.
#define MQTT_URI "wss://mqtt.farelfirdaus.site:443/"
#define MQTT_KEEPALIVE_S 60

// ── Topik ───────────────────────────────────────────────────────────────────
#define TOPIC_TELEMETRY "clara/esp1/telemetry"
#define TOPIC_STATUS "clara/esp1/status"
#define TOPIC_RFID "clara/esp1/rfid"
#define TOPIC_RFID_RESULT "clara/esp1/rfid/result"
#define TOPIC_CMD "clara/esp1/cmd"
#define TOPIC_EVENT "clara/esp1/event"

// ── Irama kirim ─────────────────────────────────────────────────────────────
// Kirim hanya saat klasifikasi berubah + heartbeat, supaya 4 jam operasi tidak
// membanjiri database dengan nilai yang sama berulang-ulang.
#define HEARTBEAT_MS 10000
#define BACA_WARNA_MS 1500      // jeda antar pembacaan warna
#define RFID_TIMEOUT_MS 5000    // tunggu balasan verdict sebelum menyerah
#define BUFFER_MAX_ENTRIES 200  // batas antrean offline di LittleFS
