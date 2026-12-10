// ═══════════════════════════════════════════════════════════════════════════
//  TES RC522 v2 — diagnostik mendalam
//
//  v1 hanya bilang "tidak merespons". v2 mengukur MENGAPA:
//    1. Stabilitas SPI  — baca VersionReg 40x, hitung yang gagal
//    2. Restart bus SPI — apakah masalahnya timing
//    3. Antena          — paksa gain max, baca TxControlReg
//    4. REQA mentah     — perintah paling dasar ke kartu
//
//  PETUNJUK DARI LO: LED modul berkedip saat kartu ditempel.
//  Itu berarti antena MENGIRIM medan DAN kartu MEMBEBANI medan — jadi
//  kartunya kemungkinan besar benar 13.56 MHz. Yang gagal adalah arah
//  sebaliknya: menerima respons (RX). ErrorReg membedakan "tidak ada sinyal"
//  dari "sinyal ada tapi rusak" — dua diagnosis yang berbeda obatnya.
//
//  Pin: SS 5 · SCK 18 · MISO 19 · MOSI 23 · RST 13
//  Upload SENDIRIAN, Serial Monitor 115200.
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
    case 0x00: return "tidak ada jawaban (MISO diam / tanpa daya)";
    case 0xFF: return "MISO selalu HIGH (MOSI/MISO tertukar?)";
    default:   return "tidak dikenal";
  }
}

// Baca VersionReg berkali-kali, hitung persentase konsisten.
static byte ujiStabil(int n, byte &dominan, int &gagal) {
  const byte pertama = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  int cocok = 0; gagal = 0;
  for (int i = 0; i < n; i++) {
    const byte v = rfid.PCD_ReadRegister(MFRC522::VersionReg);
    if (v == 0x00 || v == 0xFF) gagal++;
    if (v == pertama) cocok++;
    delay(5);
  }
  dominan = pertama;
  return (byte)((cocok * 100) / n);
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println();
  Serial.println("═══ TES RC522 v2 ═══");
  Serial.printf("pin: SS=%d SCK=%d MISO=%d MOSI=%d RST=%d\n",
                PIN_RFID_SS, PIN_RFID_SCK, PIN_RFID_MISO, PIN_RFID_MOSI, PIN_RFID_RST);

  pinMode(PIN_RFID_SS, OUTPUT);
  digitalWrite(PIN_RFID_SS, HIGH);
  SPI.begin(PIN_RFID_SCK, PIN_RFID_MISO, PIN_RFID_MOSI, PIN_RFID_SS);
  delay(50);

  // ── 1. Stabilitas SPI ────────────────────────────────────────────────────
  rfid.PCD_Init();
  delay(200); // klon butuh waktu lebih lama bangun setelah reset

  byte dom; int gagal;
  const byte pk = ujiStabil(40, dom, gagal);
  Serial.printf("\n[1] STABILITAS SPI: %u%% konsisten, %d/40 gagal\n", pk, gagal);
  Serial.printf("    VersionReg dominan : 0x%02X -> %s\n", dom, namaVersi(dom));
  if (pk < 95 || gagal > 2) {
    Serial.println("    !! SPI TIDAK STABIL: kabel longgar/panjang, atau 3.3V turun.");
  }

  // ── 2. Restart bus SPI ───────────────────────────────────────────────────
  Serial.println("\n[2] RESTART BUS SPI");
  SPI.end();
  delay(20);
  SPI.begin(PIN_RFID_SCK, PIN_RFID_MISO, PIN_RFID_MOSI, PIN_RFID_SS);
  delay(50);
  const byte pk2 = ujiStabil(40, dom, gagal);
  Serial.printf("    setelah restart: %u%% konsisten, %d gagal, ver=0x%02X\n", pk2, gagal, dom);

  // ── 3. Antena ────────────────────────────────────────────────────────────
  Serial.println("\n[3] ANTENA");
  rfid.PCD_AntennaOn();
  rfid.PCD_SetAntennaGain(MFRC522::RxGain_48dB);
  delay(50);
  Serial.printf("    gain dipaksa max : 0x%02X (harap 0x70)\n", rfid.PCD_GetAntennaGain());
  Serial.printf("    TxControlReg     : 0x%02X (bit0-1 = 11 berarti antena nyala)\n",
                rfid.PCD_ReadRegister(MFRC522::TxControlReg));
  Serial.printf("    RFCfgReg         : 0x%02X\n", rfid.PCD_ReadRegister(MFRC522::RFCfgReg));

  Serial.println("\n[4] REQA MENTAH — tempel kartu 1-2 cm, JANGAN dilepas");
  Serial.println("    REQA=OK      -> kartu menjawab; masalah di library/logika");
  Serial.println("    REQA=TIMEOUT -> tidak ada respons (RX gagal)");
  Serial.println("    ErrReg=...   -> bit 2 parity, bit 3 collision, bit 4 CRC");
  Serial.println();
}

void loop() {
  static uint32_t n = 0;
  n++;

  // REQA adalah perintah paling dasar. PICC_IsNewCardPresent melakukan hal
  // serupa, jadi REQA TIMEOUT berarti keduanya akan gagal.
  byte atqa[2] = {0, 0};
  byte atqaLen = sizeof(atqa);
  const MFRC522::StatusCode st = rfid.PICC_RequestA(atqa, &atqaLen);

  const bool ada = rfid.PICC_IsNewCardPresent();
  const bool baca = ada && rfid.PICC_ReadCardSerial();

  Serial.printf("[%4lu] REQA=", (unsigned long)n);
  if (st == MFRC522::STATUS_OK) Serial.print("OK     ");
  else if (st == MFRC522::STATUS_TIMEOUT) Serial.print("TIMEOUT");
  else Serial.printf("ERR%-3d ", (int)st);

  if (st == MFRC522::STATUS_OK) Serial.printf(" ATQA=%02X%02X", atqa[1], atqa[0]);

  const byte err = rfid.PCD_ReadRegister(MFRC522::ErrorReg);
  Serial.printf(" | ErrReg=%02X", err);

  if (baca) {
    String uid = "";
    for (byte i = 0; i < rfid.uid.size; i++) {
      if (i) uid += ":";
      if (rfid.uid.uidByte[i] < 0x10) uid += "0";
      uid += String(rfid.uid.uidByte[i], HEX);
    }
    uid.toUpperCase();
    Serial.printf(" | UID=%s | %s", uid.c_str(),
                  rfid.PICC_GetTypeName(rfid.PICC_GetType(rfid.uid.sak)));
    rfid.PICC_HaltA();
    rfid.PCD_StopCrypto1();
  }

  Serial.println();
  delay(2000);
}
