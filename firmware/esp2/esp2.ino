#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Preferences.h>
#include <time.h>
#include <sys/time.h>
#include <PS4Controller.h>
#include <Adafruit_PWMServoDriver.h>
#include <Adafruit_TCS34725.h>
#include <esp_bt_device.h>
#include "mqtt_client.h"
#include "esp_crt_bundle.h"
#include "config.h"
#include "secrets.h"

// ================= PCA9685 =================
Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(PCA9685_ADDR);
#define SERVO_MIN 150
#define SERVO_MAX 600

// Channel servo (CH 0..5)
#define SERVO_CLAW      0   // Capit (0-90)
#define SERVO_ROTATE    1   // Rotasi wrist
#define SERVO_WRIST     2   // Tekuk wrist
#define SERVO_ELBOW     3   // Siku
#define SERVO_SHOULDER  4   // Bahu
#define SERVO_BASE      5   // Base

const int HOME_ANGLES[6] = { 0, 90, 90, 90, 90, 90 };
const int MIN_ANGLES[6]  = { 0, 0, 0, 0, 0, 0 };
const int MAX_ANGLES[6]  = { 90, 180, 180, 180, 180, 180 };
int pos[6] = { 0, 90, 90, 90, 90, 90 };

const int stepSize = 1;
const int deadzone = 40;
const unsigned long updateInterval = 20;
const int CLAW_OPEN_DIRECTION = +1;

// ================= Mode & State =================
enum RobotMode { MODE_MANUAL = 0, MODE_GAMEPAD = 1, MODE_AUTO = 2 };
static RobotMode currentMode = MODE_MANUAL;
static bool robotRunning = false;
static String currentPhase = "Ready";

static portMUX_TYPE stateMux = portMUX_INITIALIZER_UNLOCKED;
static int8_t jogDir[6] = { 0, 0, 0, 0, 0, 0 };
static unsigned long lastJogMs = 0;
static String pendingCmdPayload = "";
static bool hasPendingCmd = false;

// PS4 state
static bool bluetoothReady = false;
static bool wasConnected = false;
static bool lastTriangle = false;
static volatile unsigned long lastPacketMs = 0;

// MQTT & Waktu
static esp_mqtt_client_handle_t mqtt = nullptr;
static volatile bool mqttConnected = false;
static bool timeSynced = false;
static unsigned long lastUpdate = 0;
static unsigned long lastWaitMsg = 0;
static unsigned long lastStatusMs = 0;
static unsigned long lastInaMs = 0;
static unsigned long lastTcsMs = 0;
static bool tcsSettling = false;
static float totalEnergyWh = 0.0f;
static bool inaReady = false;
static bool tcsReady = false;

// ================= TCS34725 =================
Adafruit_TCS34725 tcs = Adafruit_TCS34725(TCS34725_INTEGRATIONTIME_154MS, TCS34725_GAIN_4X);
Preferences pref;

struct Step { uint8_t atime; tcs34725Gain_t gain; float cycles; float gainX; };
static const Step steps[] = {
  {TCS34725_INTEGRATIONTIME_154MS, TCS34725_GAIN_1X, 64, 1},
  {TCS34725_INTEGRATIONTIME_154MS, TCS34725_GAIN_4X, 64, 4},
  {TCS34725_INTEGRATIONTIME_154MS, TCS34725_GAIN_16X, 64, 16},
  {TCS34725_INTEGRATIONTIME_154MS, TCS34725_GAIN_60X, 64, 60},
  {TCS34725_INTEGRATIONTIME_600MS, TCS34725_GAIN_60X, 250, 60},
};
static const int N_STEP = 5;
static int stepNow = 1;
static float wR = 1.0f, wG = 1.0f, wB = 1.0f;

static void setStep(int i) {
  stepNow = i;
  tcs.setIntegrationTime(steps[i].atime);
  tcs.setGain(steps[i].gain);
  delay((int)(steps[i].cycles * 2.4f * 2.0f) + 20);
}

static void bacaMentah(uint16_t &r, uint16_t &g, uint16_t &b, uint16_t &c) {
  delay((int)(steps[stepNow].cycles * 2.4f) + 10);
  tcs.getRawData(&r, &g, &b, &c);
}

static void autoExposure() {
  for (int i = 0; i < 10; i++) {
    uint16_t r, g, b, c;
    bacaMentah(r, g, b, c);
    if (c > 55000 && stepNow > 0) setStep(stepNow - 1);
    else if (c < 9000 && stepNow < N_STEP - 1) setStep(stepNow + 1);
    else break;
  }
}

static void bacaRate(float &r, float &g, float &b, int n) {
  autoExposure();
  float sr = 0, sg = 0, sb = 0;
  uint16_t R, G, B, C;
  for (int i = 0; i < n; i++) {
    bacaMentah(R, G, B, C);
    sr += R; sg += G; sb += B;
  }
  const float expo = steps[stepNow].cycles * steps[stepNow].gainX;
  r = sr / n / expo;
  g = sg / n / expo;
  b = sb / n / expo;
}

static void kalibrasi() {
  Serial.println("[kal] hadapkan ke kertas putih — 5 detik...");
  delay(5000);
  bacaRate(wR, wG, wB, 10);
  if (wR <= 0) wR = 1;
  if (wG <= 0) wG = 1;
  if (wB <= 0) wB = 1;
  pref.begin("kal2", false);
  pref.putFloat("wR", wR);
  pref.putFloat("wG", wG);
  pref.putFloat("wB", wB);
  pref.putBool("ada", true);
  pref.end();
  Serial.printf("[kal] selesai: wR=%.4f wG=%.4f wB=%.4f\n", wR, wG, wB);
}

static bool muatKalibrasi() {
  pref.begin("kal2", true);
  const bool ada = pref.getBool("ada", false);
  if (ada) {
    wR = pref.getFloat("wR", 1.0f);
    wG = pref.getFloat("wG", 1.0f);
    wB = pref.getFloat("wB", 1.0f);
  }
  pref.end();
  return ada;
}

static int keByte(float rn) {
  float x = constrain(rn, 0.0f, 1.0f);
  x = powf(x, 1.0f / 2.2f);
  return (int)(x * 255.0f + 0.5f);
}

static const char *namaWarna(float r, float g, float b, float &h, float &s, float &v) {
  const float mx = max(r, max(g, b)), mn = min(r, min(g, b));
  const float d = mx - mn;
  v = mx;
  s = (mx <= 0) ? 0 : d / mx;
  h = 0;
  if (d > 0) {
    if (mx == r) h = 60.0f * fmodf(((g - b) / d), 6.0f);
    else if (mx == g) h = 60.0f * (((b - r) / d) + 2.0f);
    else h = 60.0f * (((r - g) / d) + 4.0f);
    if (h < 0) h += 360.0f;
  }
  if (v < V_HITAM) return "HITAM";
  if (s < S_ABU && v > V_PUTIH) return "PUTIH";
  if (s < S_ABU) return "ABU-ABU";
  if (h < H_MERAH_KE_ORANYE || h >= H_PINK_KE_MERAH) return "MERAH";
  if (h < H_ORANYE_KE_KUNING) return "ORANYE";
  if (h < H_KUNING_KE_HIJAU) return "KUNING";
  if (h < H_HIJAU_KE_CYAN) return "HIJAU";
  if (h < H_CYAN_KE_BIRU) return "CYAN";
  if (h < H_BIRU_KE_UNGU) return "BIRU";
  if (h < H_UNGU_KE_PINK) return "UNGU";
  return "PINK";
}

// ================= Helpers: Waktu & I2C =================
static uint64_t epochMs() {
  const time_t now = time(nullptr);
  if (now < 1700000000) return 0;
  return (uint64_t)now * 1000ULL + (millis() % 1000);
}

static void scanI2C() {
  Serial.println("[i2c] Scanning bus (SDA=21, SCL=22)...");
  int found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("[i2c] ditemukan 0x%02X", addr);
      if (addr == PCA9685_ADDR) Serial.print(" (PCA9685)");
      if (addr == INA_ADDR) Serial.print(" (INA)");
      if (addr == TCS_ADDR) Serial.print(" (TCS34725)");
      Serial.println();
      found++;
    }
  }
  if (!found) Serial.println("[i2c] tidak ada perangkat terdeteksi!");
}

static int16_t readReg16(uint8_t addr, uint8_t reg) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return 0;
  Wire.requestFrom(addr, (uint8_t)2);
  if (Wire.available() < 2) return 0;
  return (int16_t)((Wire.read() << 8) | Wire.read());
}

static bool readIna(float &volt, float &amp, float &watt) {
  if (!inaReady) return false;
#if USE_INA226
  // INA226: reg 0x02 bus voltage (1.25 mV/LSB), reg 0x01 shunt voltage (2.5 uV/LSB)
  uint16_t rawBus = (uint16_t)readReg16(INA_ADDR, 0x02);
  int16_t rawShunt = readReg16(INA_ADDR, 0x01);
  volt = rawBus * 0.00125f;
  float shuntV = rawShunt * 0.0000025f;
#else
  // INA219: reg 0x02 bus voltage ((raw >> 3) * 4 mV), reg 0x01 shunt voltage (10 uV/LSB)
  uint16_t rawBus = (uint16_t)readReg16(INA_ADDR, 0x02);
  int16_t rawShunt = readReg16(INA_ADDR, 0x01);
  volt = (rawBus >> 3) * 0.004f;
  float shuntV = rawShunt * 0.00001f;
#endif
  amp = fabsf(shuntV / INA_SHUNT_OHM);
  watt = volt * amp;
  return true;
}

// ================= Servo =================
void setServo(int channel, int angle) {
  if (channel < 0 || channel > 5) return;
  angle = constrain(angle, MIN_ANGLES[channel], MAX_ANGLES[channel]);
  pos[channel] = angle;
  int pulse = map(angle, 0, 180, SERVO_MIN, SERVO_MAX);
  pwm.setPWM(channel, 0, pulse);
}

void updateServo() {
  for (int ch = 0; ch < 6; ch++) setServo(ch, pos[ch]);
}

void goHome() {
  for (int ch = 0; ch < 6; ch++) pos[ch] = HOME_ANGLES[ch];
  updateServo();
}

// ================= PS4 Mutual Exclusion =================
void onInputPacket() { lastPacketMs = millis(); }
void onConnect() { lastPacketMs = 0; }

void startPS4() {
  if (bluetoothReady) return;
  PS4.attach(onInputPacket);
  PS4.attachOnConnect(onConnect);
  bluetoothReady = PS4.begin();
  Serial.printf("[ps4] begin -> %s\n", bluetoothReady ? "OK" : "GAGAL");
}

void stopPS4() {
  if (!bluetoothReady) return;
  PS4.end();
  bluetoothReady = false;
  wasConnected = false;
  lastTriangle = false;
  lastPacketMs = 0;
  Serial.println("[ps4] dimatikan (mutual exclusion)");
}

// ================= MQTT Helpers =================
static bool mqttPublish(const char *topic, const char *payload, int qos = 1, bool retain = false) {
  if (!mqtt || !mqttConnected) return false;
  return esp_mqtt_client_publish(mqtt, topic, payload, 0, qos, retain ? 1 : 0) >= 0;
}

static const char *modeStr() {
  if (currentMode == MODE_GAMEPAD) return "gamepad";
  if (currentMode == MODE_AUTO) return "auto";
  return "manual";
}

static void publishStatus() {
  uint64_t ts = epochMs();
  char tsPart[32] = "";
  if (ts > 0) snprintf(tsPart, sizeof(tsPart), ",\"ts\":%llu", (unsigned long long)ts);
  char buf[340];
  snprintf(buf, sizeof(buf),
    "{\"online\":true,\"mode\":\"%s\",\"running\":%s,\"phase\":\"%s\","
    "\"angles\":[%d,%d,%d,%d,%d,%d],"
    "\"links\":{\"ps4\":%s,\"gamepadSupported\":true}%s}",
    modeStr(),
    robotRunning ? "true" : "false",
    currentPhase.c_str(),
    pos[0], pos[1], pos[2], pos[3], pos[4], pos[5],
    (bluetoothReady && PS4.isConnected()) ? "true" : "false",
    tsPart
  );
  mqttPublish(TOPIC_STATUS, buf, 1, true);
}

static void publishAck(long id, bool ok, const char *msg) {
  char buf[200];
  snprintf(buf, sizeof(buf),
    "{\"id\":%ld,\"status\":\"%s\",\"message\":\"%s\"}",
    id, ok ? "completed" : "failed", msg);
  mqttPublish(TOPIC_ACK, buf, 1, false);
}

static int jointNameToChannel(const String &p) {
  if (p.indexOf("\"claw\"") >= 0) return SERVO_CLAW;
  if (p.indexOf("\"rotate\"") >= 0) return SERVO_ROTATE;
  if (p.indexOf("\"wrist\"") >= 0) return SERVO_WRIST;
  if (p.indexOf("\"elbow\"") >= 0) return SERVO_ELBOW;
  if (p.indexOf("\"shoulder\"") >= 0) return SERVO_SHOULDER;
  if (p.indexOf("\"base\"") >= 0) return SERVO_BASE;
  return -1;
}

static void onMqttEvent(void *arg, esp_event_base_t base, int32_t id, void *data) {
  auto *ev = (esp_mqtt_event_handle_t)data;
  switch ((esp_mqtt_event_id_t)id) {
    case MQTT_EVENT_CONNECTED:
      mqttConnected = true;
      Serial.println("[mqtt] tersambung");
      esp_mqtt_client_subscribe(mqtt, TOPIC_CMD, 1);
      esp_mqtt_client_subscribe(mqtt, TOPIC_JOG, 0);
      publishStatus();
      break;
    case MQTT_EVENT_DISCONNECTED:
      mqttConnected = false;
      Serial.println("[mqtt] terputus");
      break;
    case MQTT_EVENT_DATA: {
      const String topic(ev->topic, ev->topic_len);
      const String payload(ev->data, ev->data_len);
      if (topic == TOPIC_JOG) {
        int di = payload.indexOf("\"d\":");
        int dir = di >= 0 ? atoi(payload.c_str() + di + 4) : 0;
        dir = constrain(dir, -1, 1);
        portENTER_CRITICAL(&stateMux);
        if (payload.indexOf("\"all\"") >= 0) {
          for (int i = 0; i < 6; i++) jogDir[i] = 0;
        } else {
          int ch = jointNameToChannel(payload);
          if (ch >= 0) jogDir[ch] = (int8_t)dir;
        }
        lastJogMs = millis();
        portEXIT_CRITICAL(&stateMux);
      } else if (topic == TOPIC_CMD) {
        portENTER_CRITICAL(&stateMux);
        pendingCmdPayload = payload;
        hasPendingCmd = true;
        portEXIT_CRITICAL(&stateMux);
      }
      break;
    }
    default: break;
  }
}

static void processPendingCmd() {
  String p;
  portENTER_CRITICAL(&stateMux);
  if (!hasPendingCmd) { portEXIT_CRITICAL(&stateMux); return; }
  p = pendingCmdPayload;
  hasPendingCmd = false;
  portEXIT_CRITICAL(&stateMux);

  int idIdx = p.indexOf("\"id\":");
  long cmdId = idIdx >= 0 ? atol(p.c_str() + idIdx + 5) : 0;

  if (p.indexOf("\"type\":\"stop\"") >= 0) {
    portENTER_CRITICAL(&stateMux);
    for (int i = 0; i < 6; i++) jogDir[i] = 0;
    portEXIT_CRITICAL(&stateMux);
    robotRunning = false;
    currentPhase = "Stopped";
    publishAck(cmdId, true, "Robot stopped");
    publishStatus();
  } else if (p.indexOf("\"type\":\"mode\"") >= 0) {
    if (robotRunning) { publishAck(cmdId, false, "Stop robot before changing mode"); return; }
    portENTER_CRITICAL(&stateMux);
    for (int i = 0; i < 6; i++) jogDir[i] = 0;
    portEXIT_CRITICAL(&stateMux);
    if (p.indexOf("\"gamepad\"") >= 0) {
      currentMode = MODE_GAMEPAD;
      currentPhase = "PS4 mode";
      startPS4();
    } else if (p.indexOf("\"auto\"") >= 0) {
      stopPS4();
      currentMode = MODE_AUTO;
      currentPhase = "Ready";
    } else {
      stopPS4();
      currentMode = MODE_MANUAL;
      currentPhase = "Manual";
    }
    publishAck(cmdId, true, "Mode updated");
    publishStatus();
  } else if (p.indexOf("\"type\":\"home\"") >= 0) {
    if (currentMode != MODE_MANUAL || robotRunning) {
      publishAck(cmdId, false, "Home requires Manual mode");
      return;
    }
    goHome();
    publishAck(cmdId, true, "Moved to home");
    publishStatus();
  } else if (p.indexOf("\"type\":\"servo\"") >= 0 || p.indexOf("\"type\":\"diagnostic\"") >= 0) {
    if (currentMode != MODE_MANUAL || robotRunning) {
      publishAck(cmdId, false, "Requires Manual mode");
      return;
    }
    int ci = p.indexOf("\"channel\":");
    int ch = ci >= 0 ? atoi(p.c_str() + ci + 10) : -1;
    if (ch < 0 || ch > 5) { publishAck(cmdId, false, "Invalid channel"); return; }
    if (p.indexOf("\"type\":\"diagnostic\"") >= 0) {
      int cur = pos[ch];
      setServo(ch, cur < MAX_ANGLES[ch] - 5 ? cur + 5 : cur - 5);
      delay(150);
      setServo(ch, cur);
      publishAck(cmdId, true, "Channel test complete");
    } else {
      int ai = p.indexOf("\"angle\":");
      int ang = ai >= 0 ? atoi(p.c_str() + ai + 8) : pos[ch];
      setServo(ch, ang);
      publishAck(cmdId, true, "Servo updated");
    }
    publishStatus();
  } else if (p.indexOf("\"type\":\"calibrate\"") >= 0) {
    if (!tcsReady) { publishAck(cmdId, false, "TCS34725 not detected"); return; }
    kalibrasi();
    publishAck(cmdId, true, "TCS34725 calibrated");
  } else if (p.indexOf("\"type\":\"color\"") >= 0) {
    if (!tcsReady) { publishAck(cmdId, false, "TCS34725 not detected"); return; }
    float r, g, b, h, s, v;
    bacaRate(r, g, b, 1);
    const int R = keByte(r / wR), G = keByte(g / wG), B = keByte(b / wB);
    const char *kelas = namaWarna(r / wR, g / wG, b / wB, h, s, v);
    uint64_t ts = epochMs();
    if (ts > 0) {
      char buf[160];
      snprintf(buf, sizeof(buf),
        "{\"device_id\":\"%s\",\"ts\":%llu,\"r\":%d,\"g\":%d,\"b\":%d,\"color_raw\":\"%s\",\"exposure\":%d}",
        DEVICE_ID, (unsigned long long)ts, R, G, B, kelas, stepNow);
      mqttPublish(TOPIC_TELEMETRY, buf, 1, false);
    }
    publishAck(cmdId, true, kelas);
  } else if (p.indexOf("\"type\":\"start\"") >= 0) {
    if (currentMode != MODE_AUTO) { publishAck(cmdId, false, "Start requires Auto mode"); return; }
    robotRunning = true;
    currentPhase = "Running";
    publishAck(cmdId, true, "Autonomous started");
    publishStatus();
  }
}

static bool syncTimeFromHttpDate() {
  WiFiClientSecure client;
  client.setInsecure();
  client.setTimeout(5);
  if (!client.connect("mqtt.farelfirdaus.site", 443)) return false;
  client.print("HEAD / HTTP/1.1\r\nHost: mqtt.farelfirdaus.site\r\nConnection: close\r\n\r\n");
  unsigned long start = millis();
  while (client.connected() && millis() - start < 4000) {
    if (!client.available()) { delay(20); continue; }
    String line = client.readStringUntil('\n');
    if (line.startsWith("date:") || line.startsWith("Date:")) {
      // Format: Date: Tue, 15 Dec 2026 04:30:56 GMT
      struct tm tm = {};
      const char *s = line.c_str() + 5;
      while (*s == ' ') s++;
      if (strptime(s, "%a, %d %b %Y %H:%M:%S", &tm)) {
        // Konversi struct tm (UTC) ke epoch tanpa bergantung TZ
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

// ================= Setup =================
void setup() {
  Serial.begin(115200);
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  scanI2C();

  pwm.begin();
  pwm.setOscillatorFrequency(27000000);
  pwm.setPWMFreq(50);
  delay(10);
  goHome();

  Wire.beginTransmission(INA_ADDR);
  inaReady = (Wire.endTransmission() == 0);
  Serial.printf("[ina] 0x%02X %s\n", INA_ADDR, inaReady ? "siap" : "tidak terdeteksi");

  if (tcs.begin(TCS_ADDR, &Wire)) {
    tcsReady = true;
    setStep(1);
    muatKalibrasi();
    Serial.println("[tcs] siap");
  } else {
    Serial.println("[tcs] tidak terdeteksi");
  }

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) delay(250);
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[wifi] IP %s\n", WiFi.localIP().toString().c_str());
    configTime(TZ_OFFSET_SEC, TZ_DST_OFFSET_SEC, NTP_SERVER_1, NTP_SERVER_2);
    t0 = millis();
    while (time(nullptr) < 1700000000 && millis() - t0 < 8000) delay(200);
    timeSynced = time(nullptr) >= 1700000000;
    if (!timeSynced) timeSynced = syncTimeFromHttpDate();
    Serial.printf("[ntp] %s\n", timeSynced ? "OK" : "GAGAL");
  }

  char uri[] = MQTT_URI;
  esp_mqtt_client_config_t cfg = {};
  cfg.broker.address.uri = uri;
  cfg.broker.verification.crt_bundle_attach = esp_crt_bundle_attach;
  cfg.credentials.username = MQTT_USER;
  cfg.credentials.authentication.password = MQTT_PASS;
  cfg.session.keepalive = MQTT_KEEPALIVE_S;
  cfg.session.last_will.topic = TOPIC_STATUS;
  cfg.session.last_will.msg = "{\"online\":false}";
  cfg.session.last_will.qos = 1;
  cfg.session.last_will.retain = 1;
  cfg.network.reconnect_timeout_ms = 5000;
  cfg.buffer.size = 2048;
  cfg.buffer.out_size = 2048;

  mqtt = esp_mqtt_client_init(&cfg);
  esp_mqtt_client_register_event(mqtt, MQTT_EVENT_ANY, onMqttEvent, nullptr);
  esp_mqtt_client_start(mqtt);

  Serial.println("ESP2 Robot Arm Ready (Mode: Manual, PS4: OFF)");
}

// ================= Loop =================
void loop() {
  processPendingCmd();

  const unsigned long nowMs = millis();

  // Retry sinkron waktu tiap 15 detik jika NTP/HTTP Date gagal saat boot
  static unsigned long lastTimeRetryMs = 0;
  if (!timeSynced && WiFi.status() == WL_CONNECTED && nowMs - lastTimeRetryMs >= 15000) {
    lastTimeRetryMs = nowMs;
    if (time(nullptr) >= 1700000000 || syncTimeFromHttpDate()) {
      timeSynced = true;
      Serial.println("[ntp] OK (fallback HTTP)");
      publishStatus();
    }
  }

  // Telemetri INA 1 Hz
  if (inaReady && nowMs - lastInaMs >= INA_INTERVAL_MS) {
    lastInaMs = nowMs;
    float v = 0, i = 0, p = 0;
    if (readIna(v, i, p)) {
      totalEnergyWh += p * (INA_INTERVAL_MS / 3600000.0f);
      uint64_t ts = epochMs();
      if (ts > 0) {
        char buf[160];
        snprintf(buf, sizeof(buf),
          "{\"device_id\":\"%s\",\"ts\":%llu,\"v\":%.2f,\"i\":%.3f,\"p\":%.2f,\"e\":%.4f}",
          DEVICE_ID, (unsigned long long)ts, v, i, p, totalEnergyWh);
        mqttPublish(TOPIC_TELEMETRY, buf, 0, false);
      }
    }
  }

  // Pembacaan warna TCS34725 non-blocking (jalan paralel bersama gerakan arm)
  if (tcsReady && timeSynced) {
    const unsigned long waitMs = tcsSettling
      ? (unsigned long)(steps[stepNow].cycles * 2.4f * 2.0f) + 25
      : TCS_INTERVAL_MS;
    if (nowMs - lastTcsMs >= waitMs) {
      lastTcsMs = nowMs;
      uint16_t rawR = 0, rawG = 0, rawB = 0, rawC = 0;
      tcs.getRawData(&rawR, &rawG, &rawB, &rawC);
      if (rawC > 55000 && stepNow > 0) {
        stepNow--;
        tcs.setIntegrationTime(steps[stepNow].atime);
        tcs.setGain(steps[stepNow].gain);
        tcsSettling = true;
      } else if (rawC < 9000 && stepNow < N_STEP - 1) {
        stepNow++;
        tcs.setIntegrationTime(steps[stepNow].atime);
        tcs.setGain(steps[stepNow].gain);
        tcsSettling = true;
      } else {
        tcsSettling = false;
        const float expo = steps[stepNow].cycles * steps[stepNow].gainX;
        const float rn = (rawR / expo) / wR;
        const float gn = (rawG / expo) / wG;
        const float bn = (rawB / expo) / wB;
        const int R = keByte(rn), G = keByte(gn), B = keByte(bn);
        float h, s, v;
        const char *kelas = namaWarna(rn, gn, bn, h, s, v);
        uint64_t ts = epochMs();
        if (ts > 0) {
          char buf[160];
          snprintf(buf, sizeof(buf),
            "{\"device_id\":\"%s\",\"ts\":%llu,\"r\":%d,\"g\":%d,\"b\":%d,\"color_raw\":\"%s\",\"exposure\":%d}",
            DEVICE_ID, (unsigned long long)ts, R, G, B, kelas, stepNow);
          mqttPublish(TOPIC_TELEMETRY, buf, 0, false);
        }
      }
    }
  }

  // Heartbeat status tiap 5 detik
  if (nowMs - lastStatusMs >= STATUS_INTERVAL_MS) {
    lastStatusMs = nowMs;
    publishStatus();
  }

  // Mode Manual: jog keyboard dengan watchdog 500 ms
  if (currentMode == MODE_MANUAL && !robotRunning) {
    if (nowMs - lastUpdate >= updateInterval) {
      lastUpdate = nowMs;
      int8_t dirCopy[6];
      portENTER_CRITICAL(&stateMux);
      if (nowMs - lastJogMs > JOG_WATCHDOG_MS) {
        for (int ch = 0; ch < 6; ch++) jogDir[ch] = 0;
      }
      for (int ch = 0; ch < 6; ch++) dirCopy[ch] = jogDir[ch];
      portEXIT_CRITICAL(&stateMux);

      bool moved = false;
      for (int ch = 0; ch < 6; ch++) {
        if (dirCopy[ch] != 0) {
          setServo(ch, pos[ch] + dirCopy[ch] * stepSize);
          moved = true;
        }
      }
      (void)moved;
    }
    delay(2);
    return;
  }

  // Mode PS4 (aktif hanya jika currentMode == MODE_GAMEPAD)
  if (currentMode != MODE_GAMEPAD || !bluetoothReady) {
    delay(5);
    return;
  }

  bool connected = PS4.isConnected();
  if (connected != wasConnected) {
    wasConnected = connected;
    if (!connected) { lastTriangle = false; lastPacketMs = 0; }
    publishStatus();
  }
  if (!connected) {
    if (nowMs - lastWaitMsg > 3000) {
      lastWaitMsg = nowMs;
      Serial.println("[ps4] Menunggu controller...");
    }
    delay(10);
    return;
  }

  const unsigned long packetMs = lastPacketMs;
  if (!packetMs || nowMs - packetMs > 150) return;
  if (nowMs - lastUpdate < updateInterval) return;
  lastUpdate = nowMs;

  bool triangle = PS4.Triangle();
  if (triangle && !lastTriangle) goHome();
  lastTriangle = triangle;

  bool changed = false;
  int lx = PS4.LStickX(), ly = PS4.LStickY(), rx = PS4.RStickX(), ry = PS4.RStickY();
  if (lx > deadzone)       { pos[SERVO_BASE] -= stepSize; changed = true; }
  else if (lx < -deadzone) { pos[SERVO_BASE] += stepSize; changed = true; }
  if (ly > deadzone)       { pos[SERVO_SHOULDER] += stepSize; changed = true; }
  else if (ly < -deadzone) { pos[SERVO_SHOULDER] -= stepSize; changed = true; }
  if (ry > deadzone)       { pos[SERVO_ELBOW] += stepSize; changed = true; }
  else if (ry < -deadzone) { pos[SERVO_ELBOW] -= stepSize; changed = true; }
  if (rx > deadzone)       { pos[SERVO_WRIST] += stepSize; changed = true; }
  else if (rx < -deadzone) { pos[SERVO_WRIST] -= stepSize; changed = true; }
  if (PS4.L1()) { pos[SERVO_ROTATE] -= stepSize; changed = true; }
  if (PS4.R1()) { pos[SERVO_ROTATE] += stepSize; changed = true; }

  bool open = PS4.L2(), close = PS4.R2();
  if (open != close) {
    pos[SERVO_CLAW] += (open ? CLAW_OPEN_DIRECTION : -CLAW_OPEN_DIRECTION) * stepSize;
    changed = true;
  }
  if (changed) updateServo();
}
