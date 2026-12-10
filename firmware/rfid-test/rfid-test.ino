// ═══════════════════════════════════════════════════════════════════════════
//  TES RC522 v5 — sapu gain + statistik error
//
//  KENAPA v5 ADA
//  -------------
//  v3/v4 mengakses register sendiri dan MELEWATKAN init analog penting:
//  TxASKReg=0x40 (paksa 100% ASK), ModeReg=0x3D, TxMode/RxMode, ModWidthReg,
//  dan timer (TModeReg/TPrescaler/TReload). Tanpa itu modulasi TX tidak standar,
//  jadi hasil REQA-nya tidak bisa dibandingkan dengan library.
//
//  v5 memakai LIBRARY untuk semuanya: init, transceive, dan baca register lewat
//  method publik. Tidak ada alamat register yang bisa salah lagi.
//
//  BUKTI YANG SUDAH KUAT (dari v2, yang juga memakai library dengan init benar):
//    REQA mengembalikan STATUS_ERROR dan STATUS_COLLISION bergantian.
//    Di sumber library:
//      STATUS_ERROR      <- ErrorReg & 0x13 (BufferOvfl | ParityErr | ProtocolErr)
//      STATUS_COLLISION   <- ErrorReg & 0x08 (CollErr)
//    Keduanya HANYA bisa terjadi setelah ada data masuk. Jadi kartu MENJAWAB,
//    tetapi frame-nya rusak.
//
//  v5 mengukur pada tingkat gain berapa frame itu menjadi bersih.
//  Gain tinggi (48 dB) bisa membuat receiver JENUH kalau kartu menempel < 5 mm —
//  itu sendiri salah satu penyebab frame rusak. Jadi gain disapu, bukan dipaku.
//
//  Pin: SS 5 · SCK 18 · MISO 19 · MOSI 23 · RST 13
//  Serial Monitor 115200. Tempel kartu, tahan, jangan dipegang-pegang.
// ═══════════════════════════════════════════════════════════════════════════

#include <SPI.h>
#include <MFRC522.h>

#define PIN_SS   5
#define PIN_SCK  18
#define PIN_MISO 19
#define PIN_MOSI 23
#define PIN_RST  13

MFRC522 rfid(PIN_SS, PIN_RST);

// Dideklarasikan sebelum fungsi pertama: Arduino IDE menyalin prototipe
// fungsi ke atas file, jadi tipe parameter harus sudah dikenal.
struct Stat {
  int ok = 0;
  int timeout = 0;
  int proto = 0;   // ProtocolErr / ParityErr / BufferOvfl
  int coll = 0;    // CollErr
  int lain = 0;
  byte atqa0 = 0;
  byte atqa1 = 0;
};

static const char *namaVersi(byte v) {
  switch (v) {
    case 0x92: return "MFRC522 asli";
    case 0x91: return "MFRC522 v1.0";
    case 0x88: return "FM17522 (klon Fudan)";
    case 0xB2: return "klon / chip lain";
    case 0x00: return "tidak ada jawaban";
    case 0xFF: return "MISO selalu HIGH";
    default:   return "tidak dikenal";
  }
}

// 40 percobaan REQA pada gain tertentu, lalu ringkas hasilnya.
static Stat ujiGain(byte gain, const char *namaGain) {
  Stat s;
  rfid.PCD_SetAntennaGain(gain);

  for (int i = 0; i < 40; i++) {
    byte atqa[2] = {0, 0};
    byte len = sizeof(atqa);
    const MFRC522::StatusCode st = rfid.PICC_RequestA(atqa, &len);

    // ErrorReg dibaca langsung setelah transaksi: nilai ini milik transaksi
    // yang baru saja selesai.
    const byte err = rfid.PCD_ReadRegister(MFRC522::ErrorReg);

    if (st == MFRC522::STATUS_OK) {
      s.ok++;
      s.atqa0 = atqa[0];
      s.atqa1 = atqa[1];
    } else if (st == MFRC522::STATUS_TIMEOUT) {
      s.timeout++;
    } else if (err & 0x13) {          // BufferOvfl | ParityErr | ProtocolErr
      s.proto++;
    } else if (err & 0x08) {          // CollErr
      s.coll++;
    } else {
      s.lain++;
    }
    delay(20);
  }

  Serial.printf("  gain %-5s : OK=%-3d timeout=%-3d frame-rusak=%-3d collision=%-3d lain=%-2d\n",
                namaGain, s.ok, s.timeout, s.proto, s.coll, s.lain);
  if (s.ok) Serial.printf("             ATQA terakhir = %02X%02X  <-- KARTU TERBACA\n",
                          s.atqa1, s.atqa0);
  return s;
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println();
  Serial.println("═══ TES RC522 v5 — sapu gain ═══");
  Serial.println("tempel kartu dan TAHAN, jangan dipegang-pegang.\n");

  SPI.begin(PIN_SCK, PIN_MISO, PIN_MOSI, PIN_SS);
  delay(50);

  // Init resmi library: TxASKReg=0x40 (100% ASK), ModeReg=0x3D, timer, antena.
  rfid.PCD_Init();
  delay(100);

  const byte ver = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  Serial.printf("VersionReg   : 0x%02X (%s)\n", ver, namaVersi(ver));

  // Uji integritas jalur MISO: tulis pola bergantian ke register uji dan baca
  // balik. VersionReg 0xB2 hanya berbeda SATU bit dari 0x92 yang benar (bit 5),
  // jadi perlu dipastikan itu versi chip, bukan bit yang macet.
  {
    const byte asli = rfid.PCD_ReadRegister(MFRC522::ModWidthReg);
    bool bagus = true;
    for (byte pola : {0x55, 0xAA, 0x00, 0xFF}) {
      rfid.PCD_WriteRegister(MFRC522::ModWidthReg, pola);
      const byte balik = rfid.PCD_ReadRegister(MFRC522::ModWidthReg);
      if (balik != pola) {
        Serial.printf("  pola 0x%02X -> balik 0x%02X  (BEDA)\n", pola, balik);
        bagus = false;
      }
    }
    rfid.PCD_WriteRegister(MFRC522::ModWidthReg, asli);
    Serial.printf("Uji jalur MISO: %s\n",
                  bagus ? "LULUS (versi chip memang tidak standar)"
                        : "GAGAL (bit macet di jalur data)");
  }

  Serial.printf("TxControlReg : 0x%02X  (bit0-1 = driver antena nyala)\n",
                rfid.PCD_ReadRegister(MFRC522::TxControlReg));
  Serial.printf("TxASKReg     : 0x%02X  (harap 0x40 = 100%% ASK)\n",
                rfid.PCD_ReadRegister(MFRC522::TxASKReg));
  Serial.printf("RFCfgReg     : 0x%02X  (gain awal)\n\n",
                rfid.PCD_ReadRegister(MFRC522::RFCfgReg));

  // Gain disapu dari rendah ke tinggi. Kalau kartu menempel sangat dekat,
  // gain tinggi bisa menjenuhkan receiver dan justru merusak frame.
  Serial.println("Menguji 4 tingkat gain, 40 percobaan masing-masing:");
  Serial.println("(butuh ~4 detik per gain)\n");

  Stat r = {};
  const struct { byte g; const char *n; } daftar[] = {
    {MFRC522::RxGain_18dB, "18dB"},
    {MFRC522::RxGain_33dB, "33dB"},
    {MFRC522::RxGain_43dB, "43dB"},
    {MFRC522::RxGain_48dB, "48dB"},
  };
  for (auto &d : daftar) {
    Stat s = ujiGain(d.g, d.n);
    r.ok += s.ok; r.timeout += s.timeout; r.proto += s.proto;
    r.coll += s.coll; r.lain += s.lain;
    if (s.ok && !r.atqa0) { r.atqa0 = s.atqa0; r.atqa1 = s.atqa1; }
  }

  // ── Baca UID kalau ada yang berhasil ─────────────────────────────────────
  Serial.println();
  if (r.ok) {
    rfid.PCD_SetAntennaGain(MFRC522::RxGain_33dB);
    if (rfid.PICC_IsNewCardPresent() && rfid.PICC_ReadCardSerial()) {
      String uid = "";
      for (byte i = 0; i < rfid.uid.size; i++) {
        if (i) uid += ":";
        if (rfid.uid.uidByte[i] < 0x10) uid += "0";
        uid += String(rfid.uid.uidByte[i], HEX);
      }
      uid.toUpperCase();
      Serial.printf("UID = %s\n", uid.c_str());
      Serial.printf("Tipe = %s\n",
                    rfid.PICC_GetTypeName(rfid.PICC_GetType(rfid.uid.sak)));
      rfid.PICC_HaltA();
      rfid.PCD_StopCrypto1();
    }
  }

  // ── Kesimpulan ───────────────────────────────────────────────────────────
  Serial.println("\n═══ KESIMPULAN ═══");
  if (r.ok > 0) {
    Serial.println("Kartu TERBACA. Catat gain mana yang berhasil di atas —");
    Serial.println("gain itulah yang akan dipakai di firmware utama.");
  } else if (r.proto + r.coll > 0) {
    Serial.println("Kartu MENJAWAB tetapi frame selalu rusak. Urutan perbaikan:");
    Serial.println("  1. Jauhkan sedikit kartu (5-15 mm). Menempel sekali bisa");
    Serial.println("     menjenuhkan receiver sehingga frame rusak.");
    Serial.println("  2. Tambah kapasitor 100uF elektrolit + 100nF keramik");
    Serial.println("     langsung di pin 3.3V dan GND modul RC522.");
    Serial.println("  3. Catu RC522 dari sumber 3.3V terpisah, jangan numpang");
    Serial.println("     regulator DevKit.");
    Serial.println("  4. Jangan taruh antena di atas logam / breadboard berlogam.");
  } else if (r.timeout > 0) {
    Serial.println("Tidak ada respons sama sekali (timeout).");
    Serial.println("  Periksa: kartu 13.56 MHz? antena tersambung? 3.3V cukup?");
  } else {
    Serial.println("Tidak bisa disimpulkan, coba ulang dengan kartu lain.");
  }
  Serial.println("\nTekan EN untuk mengulang.");
}

void loop() {
  delay(3000);
}
