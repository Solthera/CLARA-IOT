// ═══════════════════════════════════════════════════════════════════════════
//  CLARA — ESP1: stasiun penghitung lajur (3x IR) + RC522 RFID (opt-in)
//  Sensor warna TCS34725 sudah dipindah ke ESP2 — lihat firmware/tcs-backup/
//  Target: ESP32 DevKit WROOM-32 (BUKAN S3). Lihat WIRING.md untuk peta pin.
//
//  Yang dikirim:
//    clara/esp1/telemetry     → warna + hitungan lajur (saat berubah + heartbeat)
//    clara/esp1/rfid          → tap kartu, menunggu balasan verdict
//    clara/esp1/status        → retained, untuk indikator online di web
//  Yang diterima:
//    clara/esp1/rfid/result   → keputusan akses dari server
//    clara/esp1/cmd           → perintah (reset lajur / rfid on-off)
//
//  Keputusan desain penting:
//   · Semua I/O jaringan ada di task sendiri. Membaca warna butuh 154–600 ms
//     integrasi; kalau MQTT dipanggil dari loop yang sama, sampling tersendat
//     dan PALING PARAH: hitungan IR bisa terlewat.
//   · Warna dikirim saat KLASIFIKASI BERUBAH, bukan tiap pembacaan. Tanpa ini,
//     objek yang sama menghasilkan ratusan baris identik.
//   · Buffer offline di LittleFS: hotspot kampus putus bukan hal aneh.
// ═══════════════════════════════════════════════════════════════════════════

#include <Arduino.h>
#include <Wire.h>
#include <SPI.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Preferences.h>
#include <LittleFS.h>
#include <time.h>
#include <sys/time.h>
#include <MFRC522.h>
#include "mqtt_client.h" // ESP-IDF MQTT: satu-satunya yang mendukung wss di Arduino
#include "esp_crt_bundle.h" // root CA bawaan core, untuk verifikasi server wss
#include "config.h"
#include "secrets.h"

// ── Objek global ────────────────────────────────────────────────────────────
Preferences pref;
MFRC522 rfid(PIN_RFID_SS, PIN_RFID_RST);

static esp_mqtt_client_handle_t mqtt = nullptr;
static volatile bool mqttConnected = false;
static volatile bool timeSynced = false;

// ── Hitungan IR (interrupt) ─────────────────────────────────────────────────
static const uint8_t irPin[3] = {PIN_IR_R, PIN_IR_G, PIN_IR_B};
static const char *irNama[3] = {"r", "g", "b"};
static volatile uint32_t hitung[3] = {0, 0, 0};
static volatile uint32_t waktuIR[3] = {0, 0, 0};

static void IRAM_ATTR isrIR(void *arg) {
  const int i = (int)(intptr_t)arg;
  const uint32_t now = millis();
  if (now - waktuIR[i] >= IR_DEBOUNCE_MS) {
    hitung[i]++;
    waktuIR[i] = now;
  }
}

// ── Keadaan MQTT ────────────────────────────────────────────────────────────
static bool publish(const char *topic, const char *payload, int qos = 1, bool retain = false) {
  if (!mqtt || !mqttConnected) return false;
  return esp_mqtt_client_publish(mqtt, topic, payload, 0, qos, retain ? 1 : 0) >= 0;
}

// Antrean offline: satu baris per entri, "topic<TAB>payload".
// Ditulis hanya saat MQTT putus. Dibatasi BUFFER_MAX_ENTRIES supaya flash
// tidak penuh kalau internet mati berjam-jam.
static void bufferSimpan(const char *topic, const char *payload) {
  File f = LittleFS.open("/queue.txt", FILE_APPEND);
  if (!f) return;

  static uint16_t count = 0;
  if (count >= BUFFER_MAX_ENTRIES) { // buang entri tertua
    File in = LittleFS.open("/queue.txt", FILE_READ);
    String s = in.readString();
    in.close();
    const int nl = s.indexOf('\n');
    LittleFS.remove("/queue.txt");
    f.close();
    if (nl >= 0) {
      File out = LittleFS.open("/queue.txt", FILE_WRITE);
      out.print(s.substring(nl + 1));
      out.close();
    }
    f = LittleFS.open("/queue.txt", FILE_APPEND);
    if (!f) return;
  } else {
    count++;
  }
  f.printf("%s\t%s\n", topic, payload);
  f.close();
}

// Kirim ulang isi antrean setelah tersambung. Dibatasi per putaran supaya
// koneksi baru tidak langsung dihujani ratusan publish.
static void bufferKuras() {
  if (!LittleFS.exists("/queue.txt")) return;
  File f = LittleFS.open("/queue.txt", FILE_READ);
  if (!f) return;
  String sisa = "";
  int terkirim = 0;
  while (f.available()) {
    String line = f.readStringUntil('\n');
    if (!line.length()) continue;
    const int tab = line.indexOf('\t');
    if (tab < 0) continue;
    if (terkirim < 20) {
      publish(line.substring(0, tab).c_str(), line.substring(tab + 1).c_str());
      terkirim++;
    } else {
      sisa += line + "\n";
    }
  }
  f.close();
  LittleFS.remove("/queue.txt");
  if (sisa.length()) {
    File out = LittleFS.open("/queue.txt", FILE_WRITE);
    out.print(sisa);
    out.close();
  }
  if (terkirim) Serial.printf("[buf] %d entri terkirim ulang\n", terkirim);
}

// ── Waktu ───────────────────────────────────────────────────────────────────
static uint64_t epochMs() {
  // NTP memberi detik; millis() memberi fraksi. Digabung supaya beberapa
  // pembacaan dalam detik yang sama tidak bertabrakan pada UNIQUE(device_id,ts).
  const time_t now = time(nullptr);
  if (now < 1700000000) return 0; // jam belum valid
  return (uint64_t)now * 1000ULL + (millis() % 1000);
}

// ── RFID: request-response lewat MQTT ───────────────────────────────────────
// `rid` WAJIB unik lintas reboot, bukan cuma dalam satu sesi.
//
// Kunci dedupe di server adalah (device_id, rid). Versi pertama memakai
// ridCounter yang mulai dari 0 setiap boot, sehingga tap pertama setelah
// restart memakai rid=1 lagi — dan server membuangnya sebagai "duplikat"
// dari tap pertama sesi sebelumnya. Gejalanya: kartu ditempel, balasan datang,
// tapi TIDAK ADA baris baru di database. Sangat sulit dilacak karena semuanya
// tampak normal.
//
// Solusi: rid = (epoch detik saat boot) × 100000 + nomor urut.
// Selama jam perangkat benar (NTP), rid tidak mungkin bertabrakan antar boot.
// Kalau NTP gagal, dipakai nilai acak dari ESP.getEfuseMac() sebagai gantinya
// supaya tetap tidak mulai dari 0.
//
// Pengali 100000, bukan 1000: satu sesi bisa berjalan berjam-jam dan tap tidak
// dibatasi hanya oleh RFID_JEDA_MS (kartu berbeda boleh ditempel beruntun).
// Dengan 1000 slot, sesi yang menghasilkan lebih dari 1000 tap akan memakai
// rid yang bertabrakan dengan boot berikutnya — bug yang sama, hanya lebih
// lambat muncul. 100000 slot = tidak mungkin tercapai dalam satu sesi.
static uint64_t ridBootBase = 0;
static uint32_t ridCounter = 0;
static uint64_t ridTunggu = 0;
static uint32_t ridDeadline = 0;
static volatile int ridHasil = -1; // -1 belum, 0 gagal, 1 granted
static String uidTerakhir;
static uint32_t uidWaktu = 0;

// ── Saklar RFID ─────────────────────────────────────────────────────────────
// RFID mati secara default (lihat RFID_AKTIF_DEFAULT). Modul RC522 yang tidak
// terpasang tidak boleh menghentikan boot: stasiun tetap harus bisa membaca
// warna dan menghitung lajur walau RFID belum dipakai.
static volatile bool rfidAktif = false;
static bool rfidHwSiap = false;
static bool rfidTaskDibuat = false;

static bool rfidMuatPreferensi() {
  pref.begin("rfid", true);
  const bool on = pref.getBool("on", RFID_AKTIF_DEFAULT != 0);
  pref.end();
  return on;
}

static void rfidSimpanPreferensi(bool on) {
  pref.begin("rfid", false);
  pref.putBool("on", on);
  pref.end();
}

/** Inisialisasi SPI + RC522 lalu buat task pembaca. Aman dipanggil berulang. */
static bool rfidMulai() {
  if (!rfidHwSiap) {
    SPI.begin(PIN_RFID_SCK, PIN_RFID_MISO, PIN_RFID_MOSI, PIN_RFID_SS);
    rfid.PCD_Init();
    const byte ver = rfid.PCD_ReadRegister(MFRC522::VersionReg);
    if (ver == 0x00 || ver == 0xFF) {
      Serial.println("[rfid] RC522 tidak terdeteksi — cek wiring & pastikan 3.3V");
      return false;
    }
    Serial.printf("[rfid] RC522 OK (0x%02X)\n", ver);
    rfidHwSiap = true;
  }
  rfidAktif = true;
  if (!rfidTaskDibuat) {
    xTaskCreate(taskRFID, "rfid", 4096, nullptr, 1, nullptr);
    rfidTaskDibuat = true;
  }
  return true;
}

static void rfidHentikan() {
  rfidAktif = false;
  Serial.println("[rfid] dimatikan");
}

static void ridSiapkan() {
  const time_t now = time(nullptr);
  if (now >= 1700000000) {
    // 100000 slot per detik boot. Sisa bagi 100 juta detik (~3,2 tahun) membuat
    // nilainya tidak tumbuh tanpa batas, tapi tetap unik dalam rentang pakai.
    ridBootBase = ((uint64_t)now % 100000000ULL) * 100000ULL;
  } else {
    // Tanpa jam: pakai MAC chip. Tetap unik per board, tidak mulai dari nol.
    ridBootBase = ((uint64_t)(ESP.getEfuseMac() & 0xFFFFF) + 1ULL) * 100000000ULL;
  }
  Serial.printf("[rfid] rid base = %llu\n", (unsigned long long)ridBootBase);
}

static void rfidKirim(const String &uid) {
  ridCounter++;
  ridTunggu = ridBootBase + ridCounter;
  ridHasil = -1;
  ridDeadline = millis() + RFID_TIMEOUT_MS;

  char p[192];
  snprintf(p, sizeof p, "{\"rid\":%llu,\"uid\":\"%s\",\"device_id\":\"%s\"}",
           (unsigned long long)ridTunggu, uid.c_str(), DEVICE_ID);

  if (!publish(TOPIC_RFID, p)) {
    bufferSimpan(TOPIC_RFID, p);
    Serial.println("[rfid] offline — tap disimpan ke buffer");
  }
}

// Task RFID terpisah: PICC_ReadCardSerial bisa menunggu, dan itu tidak boleh
// menahan pembacaan warna.
static void taskRFID(void *) {
  for (;;) {
    if (!rfidAktif) { vTaskDelay(pdMS_TO_TICKS(250)); continue; }
    if (rfid.PICC_IsNewCardPresent() && rfid.PICC_ReadCardSerial()) {
      String uid = "";
      for (byte i = 0; i < rfid.uid.size; i++) {
        if (uid.length()) uid += ":";
        if (rfid.uid.uidByte[i] < 0x10) uid += "0";
        uid += String(rfid.uid.uidByte[i], HEX);
      }
      uid.toUpperCase();

      const uint32_t now = millis();
      if (uid != uidTerakhir || now - uidWaktu > RFID_JEDA_MS) {
        uidTerakhir = uid;
        uidWaktu = now;
        Serial.printf("[rfid] %s\n", uid.c_str());
        rfidKirim(uid);
      }
      rfid.PICC_HaltA();
      rfid.PCD_StopCrypto1();
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

// ── Handler MQTT ────────────────────────────────────────────────────────────
static void onMqttEvent(void *, esp_event_base_t, int32_t id, void *data) {
  auto *ev = (esp_mqtt_event_handle_t)data;
  switch ((esp_mqtt_event_id_t)id) {
    case MQTT_EVENT_CONNECTED: {
      mqttConnected = true;
      Serial.println("[mqtt] tersambung");
      esp_mqtt_client_subscribe(mqtt, TOPIC_RFID_RESULT, 1);
      esp_mqtt_client_subscribe(mqtt, TOPIC_CMD, 1);
      char st[96];
      snprintf(st, sizeof st, "{\"online\":true,\"device\":\"%s\"}", DEVICE_ID);
      publish(TOPIC_STATUS, st, 1, true);
      bufferKuras();
      break;
    }
    case MQTT_EVENT_DISCONNECTED:
      mqttConnected = false;
      Serial.println("[mqtt] terputus");
      break;
    case MQTT_EVENT_DATA: {
      const String topic(ev->topic, ev->topic_len);
      const String payload(ev->data, ev->data_len);

      if (topic == TOPIC_RFID_RESULT) {
        // Ambil "rid" dan "ok" tanpa pustaka JSON: payload kecil dan tetap.
        // strtoull, BUKAN strtoul: rid sekarang 64-bit (basis epoch × 1000).
        // Dengan strtoul, balasan tidak akan pernah cocok dan perangkat selalu
        // mengira server tidak menjawab.
        const int ri = payload.indexOf("\"rid\":");
        const uint64_t rid = ri >= 0
            ? strtoull(payload.c_str() + ri + 6, nullptr, 10)
            : 0ULL;
        if (rid != ridTunggu) break; // balasan untuk tap lain
        ridHasil = payload.indexOf("\"ok\":true") >= 0 ? 1 : 0;
        Serial.printf("[rfid] verdict rid=%llu → %s\n",
                      (unsigned long long)rid, ridHasil ? "diterima" : "ditolak");
      } else if (topic == TOPIC_CMD) {
        // "calibrate" sudah tidak dilayani: TCS34725 pindah ke ESP2, jadi
        // tidak ada lagi yang perlu dikalibrasi di sini. Perintah itu sekarang
        // diabaikan, bukan dihapus diam-diam dari dokumentasi topik.
        if (payload.indexOf("\"rfid\"") >= 0) {
          // {"cmd":"rfid","on":true|false}
          // Default MATI. Menyalakan akan mencoba inisialisasi RC522; kalau
          // modul tidak ada, perintah gagal tapi stasiun tetap jalan.
          const bool nyalakan = payload.indexOf("\"on\":true") >= 0;
          if (nyalakan) {
            const bool ok = rfidMulai();
            rfidSimpanPreferensi(ok);
            char ev[96];
            snprintf(ev, sizeof ev,
                     "{\"event\":\"rfid\",\"on\":%s,\"ts\":%llu}",
                     ok ? "true" : "false", (unsigned long long)epochMs());
            if (!publish(TOPIC_EVENT, ev)) bufferSimpan(TOPIC_EVENT, ev);
            Serial.printf("[cmd] rfid %s\n", ok ? "ON" : "GAGAL (modul tidak terdeteksi)");
          } else {
            rfidHentikan();
            rfidSimpanPreferensi(false);
            char ev[96];
            snprintf(ev, sizeof ev,
                     "{\"event\":\"rfid\",\"on\":false,\"ts\":%llu}",
                     (unsigned long long)epochMs());
            if (!publish(TOPIC_EVENT, ev)) bufferSimpan(TOPIC_EVENT, ev);
          }
        } else if (payload.indexOf("reset") >= 0) {
          // Lane: "r", "g", "b", atau "all"/tanpa lane = ketiganya.
          //
          // PENTING: kalau payload MENYEBUT lane tapi nilainya tidak dikenali
          // (salah ketik, huruf besar, versi web lebih baru), perintah DIBATALKAN
          // — bukan dianggap "semua". Menghapus ketiga hitungan karena payload
          // yang tidak dipahami adalah kerugian yang tidak bisa dibatalkan.
          int mulai = 0, akhir = 2;
          const bool adaFieldLane = payload.indexOf("\"lane\"") >= 0;
          bool laneDikenal = false;

          if (payload.indexOf("\"lane\":\"r\"") >= 0) { mulai = 0; akhir = 0; laneDikenal = true; }
          else if (payload.indexOf("\"lane\":\"g\"") >= 0) { mulai = 1; akhir = 1; laneDikenal = true; }
          else if (payload.indexOf("\"lane\":\"b\"") >= 0) { mulai = 2; akhir = 2; laneDikenal = true; }
          else if (payload.indexOf("\"lane\":\"all\"") >= 0) { mulai = 0; akhir = 2; laneDikenal = true; }

          if (adaFieldLane && !laneDikenal) {
            Serial.println("[cmd] reset DIBATALKAN — lane tidak dikenali");
            char ev[128];
            snprintf(ev, sizeof ev,
                     "{\"event\":\"lane_reset_ditolak\",\"ts\":%llu}",
                     (unsigned long long)epochMs());
            if (!publish(TOPIC_EVENT, ev)) bufferSimpan(TOPIC_EVENT, ev);
          } else {

          noInterrupts();
          for (int i = mulai; i <= akhir; i++) { hitung[i] = 0; waktuIR[i] = 0; }
          interrupts();

          // Balas supaya web tahu perintah ini BENAR-BENAR sampai ke alat.
          // Tanpa balasan, tombol reset hanya tampak berhasil padahal bisa
          // saja perintahnya hilang saat perangkat sedang offline.
          char ev[128];
          snprintf(ev, sizeof ev,
                   "{\"event\":\"lane_reset\",\"lane\":\"%s\",\"ts\":%llu}",
                   (mulai == akhir) ? irNama[mulai] : "all",
                   (unsigned long long)epochMs());
          if (!publish(TOPIC_EVENT, ev)) bufferSimpan(TOPIC_EVENT, ev);
          Serial.printf("[cmd] hitungan direset: %s\n",
                        (mulai == akhir) ? irNama[mulai] : "semua");
          }
        }
      }
      break;
    }
    default: break;
  }
}

// ── Task lajur: kirim hitungan IR bila berubah ───────────────────────────────
// Sensor warna (TCS34725) sudah dipindah ke ESP2, jadi task ini tidak lagi
// membaca I2C. Yang dikirim hanya hitungan tiga lajur — itu saja yang dimiliki
// ESP1 sekarang.
static void taskSensor(void *) {
  uint32_t hitungLalu[3] = {0, 0, 0};
  bool pertama = true;
  uint32_t beatTerakhir = 0;

  for (;;) {
    // Snapshot penghitung. ISR bisa menaikkannya di tengah pembacaan, jadi
    // ketiga nilai diambil dengan interrupt dimatikan sesaat — supaya yang
    // dikirim adalah keadaan satu titik waktu, bukan campuran sebelum/sesudah
    // satu objek lewat.
    uint32_t hitungKini[3];
    noInterrupts();
    for (int i = 0; i < 3; i++) hitungKini[i] = hitung[i];
    interrupts();

    const uint32_t now = millis();
    const bool lajurBerubah = hitungKini[0] != hitungLalu[0]
                           || hitungKini[1] != hitungLalu[1]
                           || hitungKini[2] != hitungLalu[2];
    const bool heartbeat = now - beatTerakhir >= HEARTBEAT_MS;

    if (pertama || lajurBerubah || heartbeat) {
      const uint64_t ts = epochMs();
      if (ts) {
        char p[192];
        snprintf(p, sizeof p,
                 "{\"device_id\":\"%s\",\"ts\":%llu,"
                 "\"counts\":{\"r\":%lu,\"g\":%lu,\"b\":%lu}}",
                 DEVICE_ID, (unsigned long long)ts,
                 (unsigned long)hitungKini[0], (unsigned long)hitungKini[1], (unsigned long)hitungKini[2]);

        // Dibatasi BACA_LAJUR_MS: maksimal satu kiriman per siklus, jadi
        // lonjakan objek tidak membanjiri broker (internet lewat hotspot).
        if (!publish(TOPIC_TELEMETRY, p)) bufferSimpan(TOPIC_TELEMETRY, p);
        else if (lajurBerubah) Serial.printf("[kirim] lajur r=%lu g=%lu b=%lu\n",
                 (unsigned long)hitungKini[0], (unsigned long)hitungKini[1], (unsigned long)hitungKini[2]);

        for (int i = 0; i < 3; i++) hitungLalu[i] = hitungKini[i];
        beatTerakhir = now;
        pertama = false;
      }
    }

    vTaskDelay(pdMS_TO_TICKS(BACA_LAJUR_MS));
  }
}

// ── Setup ───────────────────────────────────────────────────────────────────
static void wifiSambung() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false); // modem sleep membuat latensi MQTT melonjak
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.printf("[wifi] menyambung ke %s", WIFI_SSID);
  const uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 30000) {
    delay(500);
    Serial.print('.');
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[wifi] IP %s, RSSI %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  } else {
    Serial.println("[wifi] GAGAL — perangkat tetap jalan offline, data masuk buffer");
  }
}

static bool syncTimeFromHttpDate() {
  WiFiClientSecure client;
  client.setInsecure();
  client.setTimeout(5);
  if (!client.connect("mqtt.farelfirdaus.site", 443)) return false;
  client.print("HEAD / HTTP/1.1\r\nHost: mqtt.farelfirdaus.site\r\nConnection: close\r\n\r\n");
  const uint32_t start = millis();
  while (client.connected() && millis() - start < 4000) {
    if (!client.available()) { delay(20); continue; }
    String line = client.readStringUntil('\n');
    if (line.startsWith("date:") || line.startsWith("Date:")) {
      struct tm tm = {};
      const char *s = line.c_str() + 5;
      while (*s == ' ') s++;
      if (strptime(s, "%a, %d %b %Y %H:%M:%S", &tm)) {
        setenv("TZ", "UTC0", 1);
        tzset();
        time_t t = mktime(&tm);
        struct timeval tv = { .tv_sec = t, .tv_usec = 0 };
        settimeofday(&tv, nullptr);
        client.stop();
        return t >= 1700000000;
      }
    }
    if (line == "\r" || line.length() == 0) break;
  }
  client.stop();
  return false;
}

void setup() {
  Serial.begin(115200);
  delay(400);
  Serial.println("\n=== CLARA ESP1 (ESP32 WROOM) ===");

  if (!LittleFS.begin(true)) Serial.println("[fs] LittleFS gagal — buffer offline mati");

  wifiSambung();

  configTime(TZ_OFFSET_SEC, TZ_DST_OFFSET_SEC, NTP_SERVER_1, NTP_SERVER_2);
  const uint32_t t1 = millis();
  time_t now = time(nullptr);
  while (now < 1700000000 && millis() - t1 < 15000) { delay(300); now = time(nullptr); }
  timeSynced = now >= 1700000000;
  if (!timeSynced) timeSynced = syncTimeFromHttpDate();
  Serial.printf("[ntp] %s\n", timeSynced ? "waktu tersinkron" : "GAGAL — data akan ditahan");

  // I2C dan tombol kalibrasi ikut dihapus: keduanya hanya dipakai TCS34725
  // yang sekarang ada di ESP2. LED penerangan tetap dinyalakan — kalau nanti
  // sensor warna tetap di ESP1 (belum dipindah), objek masih tersorot.
  ledcAttach(PIN_LED, 5000, 8);
  ledcWrite(PIN_LED, LED_DUTY);

  for (int i = 0; i < 3; i++) {
    pinMode(irPin[i], INPUT_PULLUP);
    attachInterruptArg(irPin[i], isrIR, (void *)(intptr_t)i, IR_AKTIF_LOW ? FALLING : RISING);
  }

  // RFID tidak lagi diinisialisasi di sini. Modul RC522 yang tidak terpasang
  // dulu membuat boot berhenti di SPI/PCD_Init, padahal warna & lajur tidak
  // membutuhkannya. Sekarang RFID menyala hanya kalau disuruh:
  //   - preferensi NVS menyimpan 'on', atau
  //   - perintah MQTT {"cmd":"rfid","on":true}
  ridSiapkan(); // rid harus unik lintas reboot — lihat catatan di atas
  if (rfidMuatPreferensi()) {
    if (!rfidMulai()) Serial.println("[rfid] gagal dinyalakan — lanjut tanpa RFID");
  } else {
    Serial.println("[rfid] mati (default) — nyalakan: {\"cmd\":\"rfid\",\"on\":true}");
  }

  // MQTT: wss wajib, karena broker dijangkau lewat Cloudflare Tunnel.
  char uri[] = MQTT_URI;
  esp_mqtt_client_config_t cfg = {};
  cfg.broker.address.uri = uri;
  // WAJIB untuk wss://. Tanpa salah satu opsi verifikasi di sini, esp-tls
  // menolak membuat koneksi dengan error:
  //   "No server verification option set in esp_tls_cfg_t structure"
  // Ini bukan peringatan — koneksi tidak akan pernah terbentuk.
  //
  // crt_bundle_attach memakai kumpulan root CA yang sudah tertanam di core
  // ESP32 (CONFIG_MBEDTLS_CERTIFICATE_BUNDLE=y), jadi sertifikat Cloudflare
  // (Google Trust Services) diverifikasi dengan benar. Alternatifnya
  // certificate=<PEM>, tapi itu harus diperbarui manual saat CA berubah.
  cfg.broker.verification.crt_bundle_attach = esp_crt_bundle_attach;
  cfg.credentials.username = MQTT_USER;
  cfg.credentials.authentication.password = MQTT_PASS;
  cfg.session.keepalive = MQTT_KEEPALIVE_S;
  cfg.session.last_will.topic = TOPIC_STATUS;
  cfg.session.last_will.msg = "{\"online\":false}";
  cfg.session.last_will.msg_len = 0;
  cfg.session.last_will.qos = 1;
  cfg.session.last_will.retain = 1;
  cfg.network.reconnect_timeout_ms = 5000;
  cfg.buffer.size = 2048;      // hemat RAM: ESP32 biasa hanya ~300 KB heap
  cfg.buffer.out_size = 2048;

  mqtt = esp_mqtt_client_init(&cfg);
  esp_mqtt_client_register_event(mqtt, MQTT_EVENT_ANY, onMqttEvent, nullptr);
  esp_mqtt_client_start(mqtt);

  xTaskCreate(taskSensor, "sensor", 6144, nullptr, 2, nullptr);
  Serial.printf("[sys] heap %u B, siap\n", ESP.getFreeHeap());
}

void loop() {
  // loop() sengaja kosong: semua pekerjaan ada di task masing-masing.
  // Membaca tombol di sini tetap aman karena tidak memblokir.
  static uint32_t lastTimeRetry = 0;
  if (!timeSynced && WiFi.status() == WL_CONNECTED && millis() - lastTimeRetry > 15000) {
    lastTimeRetry = millis();
    if (time(nullptr) >= 1700000000 || syncTimeFromHttpDate()) {
      timeSynced = true;
      Serial.println("[ntp] waktu tersinkron (fallback HTTP)");
    }
  }
  static uint32_t lastBeat = 0;
  if (millis() - lastBeat > 10000) {
    lastBeat = millis();
    Serial.printf("[sys] heap %u B, mqtt %s, wifi %d dBm\n",
                  ESP.getFreeHeap(), mqttConnected ? "ON" : "off", WiFi.RSSI());
  }
  delay(200);
}
