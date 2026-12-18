#pragma once

// ── Perangkat & I2C ─────────────────────────────────────────────────────────
#define DEVICE_ID "CLARA-ESP2"
#define PIN_I2C_SDA 21
#define PIN_I2C_SCL 22
#define PCA9685_ADDR 0x40

// Sensor daya INA pada bus I2C yang sama.
// CATATAN: INA226 default beralamat 0x40 (bentrok dengan PCA9685 0x40!).
// Pastikan salah satu sudah diubah alamatnya (misal jumper A0 INA -> 0x41).
#define USE_INA226 1          // 1 = INA226, 0 = INA219
#define INA_ADDR 0x41         // ganti sesuai hasil I2C scanner saat boot
#define INA_SHUNT_OHM 0.1f    // resistor shunt pada modul INA (ohm)
#define INA_INTERVAL_MS 1000  // kirim telemetri daya 1 Hz

// Sensor warna TCS34725 (pindah dari ESP1 ke ESP2)
#define TCS_ADDR 0x29
#define H_PINK_KE_MERAH    325
#define H_MERAH_KE_ORANYE   15
#define H_ORANYE_KE_KUNING  50
#define H_KUNING_KE_HIJAU   72
#define H_HIJAU_KE_CYAN    160
#define H_CYAN_KE_BIRU     200
#define H_BIRU_KE_UNGU     270
#define H_UNGU_KE_PINK     310
#define V_HITAM 0.09f
#define S_ABU   0.12f
#define V_PUTIH 0.60f

// ── Jaringan & broker ───────────────────────────────────────────────────────
#define NTP_SERVER_1 "pool.ntp.org"
#define NTP_SERVER_2 "time.google.com"
#define TZ_OFFSET_SEC (7 * 3600) // WIB = UTC+7
#define TZ_DST_OFFSET_SEC 0

// Broker diakses lewat Cloudflare Tunnel (wajib wss:// port 443)
#define MQTT_URI "wss://mqtt.farelfirdaus.site:443/"
#define MQTT_KEEPALIVE_S 60

// ── Topik MQTT ESP2 ─────────────────────────────────────────────────────────
#define TOPIC_CMD       "clara/esp2/cmd"
#define TOPIC_JOG       "clara/esp2/jog"
#define TOPIC_ACK       "clara/esp2/ack"
#define TOPIC_STATUS    "clara/esp2/status"
#define TOPIC_TELEMETRY "clara/esp2/telemetry"

// ── Kontrol & watchdog ──────────────────────────────────────────────────────
#define JOG_WATCHDOG_MS 500   // hentikan jog jika keepalive terputus > 500 ms
#define STATUS_INTERVAL_MS 5000
#define TCS_INTERVAL_MS 1500  // pembacaan warna non-blocking tiap 1.5 detik
