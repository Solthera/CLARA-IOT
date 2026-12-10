// ═══════════════════════════════════════════════════════════════════════════
//  TES RC522 SAJA — tanpa WiFi, tanpa MQTT, tanpa TCS34725, tanpa IR.
//
//  Tujuan: memisahkan masalah RFID dari bagian lain firmware.
//  Kalau sketch ini juga tidak menemukan kartu, masalahnya di hardware
//  (kartu / daya / modul). Kalau di sini BERHASIL tapi di firmware utama tidak,
//  masalahnya di interaksi antar-bagian (daya bersama, SPI, atau task).
//
//  Pin sama dengan firmware utama:
//    SS 5 · SCK 18 · MISO 19 · MOSI 23 · RST 13
//
//  Upload sketch ini SENDIRIAN (bukan bersama esp1.ino), buka Serial Monitor
//  115200, lalu tempel kartu.
// ═══════════════════════════════════════════════════════════════════════════

#include <SPI.h>
#include <MFRC522.h>

#define PIN_RFID_SS   5
#define PIN_RFID_SCK  18
#define PIN_RFID_MISO 19
#define PIN_RFID_MOSI 23
#define PIN_RFID_RST  13

MFRC522 rfid(PIN_RFID_SS, PIN_RFID_RST);

static const char *namaVersi(byte v) {
  switch (v) {
    case 0x92: return "MFRC522 asli (0x92)";
    case 0x91: return "MFRC522 varian (0x91)";
    case 0x82: return "klon (0x82)";
    case 0xB2: return "KLON / chip lain (0xB2)";
    case 0x12: return "klon (0x12)";
    case 0x00: return "tidak ada jawaban (MISO mati / tidak ada daya)";
    case 0xFF: return "MISO selalu HIGH (MOSI/MISO tertukar?)";
    default:   return "tidak dikenal";
  }
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println();
  Serial.println("=== TES RC522 ===");
  Serial.printf("pin: SS=%d SCK=%d MISO=%d MOSI=%d RST=%d\n",
                PIN_RFID_SS, PIN_RFID_SCK, PIN_RFID_MISO, PIN_RFID_MOSI, PIN_RFID_RST);

  pinMode(PIN_RFID_SS, OUTPUT);
  digitalWrite(PIN_RFID_SS, HIGH);

  SPI.begin(PIN_RFID_SCK, PIN_RFID_MISO, PIN_RFID_MOSI, PIN_RFID_SS);
  rfid.PCD_Init();
  delay(100);

  // Baca register identitas beberapa kali. Nilai yang berubah-ubah antar
  // pembacaan berarti jalur SPI tidak stabil (kabel panjang / kontak buruk).
  Serial.print("VersionReg: ");
  for (int i = 0; i < 5; i++) {
    byte v = rfid.PCD_ReadRegister(MFRC522::VersionReg);
    Serial.printf("0x%02X ", v);
    delay(60);
  }
  Serial.println();

  const byte ver = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  Serial.printf("terbaca sebagai: %s\n", namaVersi(ver));

  if (ver == 0x00 || ver == 0xFF) {
    Serial.println();
    Serial.println("!!! MODUL TIDAK MERESPONS !!!");
    Serial.println("Periksa berurutan:");
    Serial.println("  1. RC522 dapat 3.3V? (5V merusaknya, tapi 3.3V kurang juga mati)");
    Serial.println("  2. Kabel MISO(19) dan MOSI(23) tidak tertukar?");
    Serial.println("  3. SS di GPIO5, bukan GPIO lain?");
    Serial.println("  4. RST di GPIO13, terhubung?");
    Serial.println("  5. Kabel jumper longgar? (paling sering)");
  } else {
    Serial.println("Modul menjawab di SPI. Antena dinyalakan.");
  }

  rfid.PCD_AntennaOn();
  byte gain = rfid.PCD_GetAntennaGain();
  Serial.printf("Antenna gain register: 0x%02X\n", gain);
  Serial.println();
  Serial.println("Tempel kartu sekarang. Polling tiap 250 ms...");
  Serial.println("(kartu harus 13.56 MHz — MIFARE/NTAG. Kartu 125 kHz TIDAK akan terbaca)");
  Serial.println();
}

void loop() {
  static uint32_t n = 0;
  static uint32_t lastBeat = 0;
  n++;

  const bool ada = rfid.PICC_IsNewCardPresent();
  const bool baca = ada && rfid.PICC_ReadCardSerial();

  if (baca) {
    String uid = "";
    for (byte i = 0; i < rfid.uid.size; i++) {
      if (i) uid += ":";
      if (rfid.uid.uidByte[i] < 0x10) uid += "0";
      uid += String(rfid.uid.uidByte[i], HEX);
    }
    uid.toUpperCase();
    Serial.printf(">>> KARTU TERBACA (%d byte): %s\n", rfid.uid.size, uid.c_str());

    // Jenis kartu membantu memastikan modelnya benar
    MFRC522::PICC_Type t = rfid.PICC_GetType(rfid.uid.sak);
    Serial.printf("    tipe: %s\n", rfid.PICC_GetTypeName(t));

    rfid.PICC_HaltA();
    rfid.PCD_StopCrypto1();
  }

  // Status tiap 5 detik, supaya terlihat alat memang hidup walau belum ada kartu
  if (millis() - lastBeat > 5000) {
    lastBeat = millis();
    byte v = rfid.PCD_ReadRegister(MFRC522::VersionReg);
    Serial.printf("[status] %lu poll | ada-kartu=%s | ver=0x%02X | heap=%u\n",
                  (unsigned long)n, ada ? "ya" : "tidak", v, ESP.getFreeHeap());
  }

  delay(250);
}
