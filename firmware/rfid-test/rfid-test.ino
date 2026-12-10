// ═══════════════════════════════════════════════════════════════════════════
//  TES RC522 v3 — baca mentah, dua kecepatan SPI
//
//  Kenapa v3 ada: v2 melaporkan REQA=ERR1/ERR2, BUKAN TIMEOUT.
//     ERR1 = STATUS_ERROR      (respons diterima, tapi bukan frame 16-bit yang sah)
//     ERR2 = STATUS_COLLISION  (bit collision terdeteksi saat menerima)
//  Artinya kartu MENJAWAB, tetapi datanya rusak. Itu diagnosis berbeda dari
//  "tidak ada jawaban", dan obatnya juga berbeda.
//
//  v2 juga punya cacat: ErrorReg dibaca SETELAH PICC_IsNewCardPresent, dan
//  fungsi itu membersihkan flag error. Karena itu ErrReg selalu 00 dan tidak
//  memberi informasi apa pun. v3 membaca register langsung tanpa library,
//  sehingga ErrorReg, CollReg, dan isi FIFO terlihat apa adanya.
//
//  Dua kecepatan SPI diuji dalam satu jalankan: 1 MHz lalu 4 MHz.
//  Klon (0xB2) + kabel jumper panjang sering gagal di 4 MHz.
//
//  Pin: SS 5 · SCK 18 · MISO 19 · MOSI 23 · RST 13
// ═══════════════════════════════════════════════════════════════════════════

#include <SPI.h>

#define PIN_SS   5
#define PIN_SCK  18
#define PIN_MISO 19
#define PIN_MOSI 23
#define PIN_RST  13

// Alamat register MFRC522 — pakai nilai MENTAH dari datasheet (0x01, 0x04, …).
// Pergeseran ke format SPI dilakukan SEKALI di regRead/regWrite.
//
// Peringatan: versi pertama file ini menulis (0x01 << 1) di sini LALU menggeser
// lagi di regRead, sehingga setiap akses menuju alamat yang salah. Gejalanya:
// VersionReg terbaca 0x00 ("20/20 baca gagal") dan FIFO berisi sampah berulang.
// Jangan menambahkan << 1 di sini.
#define REG_COMMAND     0x01
#define REG_COM_IRQ     0x04
#define REG_ERROR       0x06
#define REG_STATUS2     0x08
#define REG_FIFO_DATA   0x09
#define REG_FIFO_LEVEL  0x0A
#define REG_CONTROL     0x0C
#define REG_BIT_FRAMING 0x0D
#define REG_COLL        0x0E
#define REG_TX_CONTROL  0x14
#define REG_RF_CFG      0x26
#define REG_VERSION     0x37

#define CMD_IDLE        0x00
#define CMD_TRANSCEIVE  0x0C
#define PICC_REQA       0x26
#define PICC_WUPA       0x52

// Struk ini HARUS dideklarasikan sebelum fungsi pertama. Arduino IDE
// menyalin prototipe fungsi ke bagian atas file, jadi tipe yang dipakai di
// parameter harus sudah dikenal saat itu — kalau tidak: "does not name a type".
struct HasilReqA {
  byte errReg;
  byte collReg;
  byte fifoLevel;
  byte irq;
  byte bytes[8];
};

static uint32_t spiSpeed = 1000000;

static void regWrite(byte reg, byte val) {
  SPI.beginTransaction(SPISettings(spiSpeed, MSBFIRST, SPI_MODE0));
  digitalWrite(PIN_SS, LOW);
  SPI.transfer((reg << 1) & 0x7E);
  SPI.transfer(val);
  digitalWrite(PIN_SS, HIGH);
  SPI.endTransaction();
}

static byte regRead(byte reg) {
  SPI.beginTransaction(SPISettings(spiSpeed, MSBFIRST, SPI_MODE0));
  digitalWrite(PIN_SS, LOW);
  SPI.transfer(((reg << 1) & 0x7E) | 0x80);
  const byte v = SPI.transfer(0x00);
  digitalWrite(PIN_SS, HIGH);
  SPI.endTransaction();
  return v;
}

static void regSetBits(byte reg, byte mask) { regWrite(reg, regRead(reg) | mask); }

static void pcdReset() {
  regWrite(REG_COMMAND, 0x0F); // SoftReset
  delay(50);
}

static void antennaOn() {
  if (!(regRead(REG_TX_CONTROL) & 0x03)) regSetBits(REG_TX_CONTROL, 0x03);
}

// REQA mentah: kirim frame 7-bit, tunggu, laporkan apa adanya.
static HasilReqA reqaMentah(byte cmd) {
  HasilReqA h = {};

  regWrite(REG_COMMAND, CMD_IDLE);
  regWrite(REG_COM_IRQ, 0x7F);      // bersihkan flag interrupt
  regWrite(REG_FIFO_LEVEL, 0x80);   // kosongkan FIFO
  regWrite(REG_FIFO_DATA, cmd);
  regWrite(REG_COMMAND, CMD_TRANSCEIVE);
  regWrite(REG_BIT_FRAMING, 0x87);  // StartSend + TxLastBits=7

  for (int i = 0; i < 250; i++) {
    h.irq = regRead(REG_COM_IRQ);
    if (h.irq & 0x30) break;        // RxIRq / IdleIRq
    if (h.irq & 0x01) break;        // TimerIRq
    delayMicroseconds(100);
  }

  regWrite(REG_BIT_FRAMING, 0x00);

  // Dibaca SEBELUM operasi lain: flag error mudah hilang.
  h.errReg = regRead(REG_ERROR);
  h.collReg = regRead(REG_COLL);
  // FIFOLevelReg: bit 0-6 = jumlah byte, bit 7 = flag overflow.
  // Tanpa mask, nilai 0x80 (overflow) terbaca sebagai "128 byte".
  h.fifoLevel = regRead(REG_FIFO_LEVEL) & 0x7F;

  for (byte i = 0; i < 8 && i < h.fifoLevel; i++) h.bytes[i] = regRead(REG_FIFO_DATA);
  return h;
}

static void jelaskanError(byte e) {
  if (!e) { Serial.print("(bersih)"); return; }
  if (e & 0x80) Serial.print("TempErr ");
  if (e & 0x40) Serial.print("BufferOvfl ");
  if (e & 0x20) Serial.print("CollErr ");
  if (e & 0x10) Serial.print("ProtocolErr ");
  if (e & 0x08) Serial.print("ParityErr ");
  if (e & 0x04) Serial.print("CRCErr ");
  if (e & 0x02) Serial.print("WrColl ");
}

static void ujiKecepatan(uint32_t speed) {
  spiSpeed = speed;
  Serial.printf("\n-- SPI %lu kHz --\n", (unsigned long)(speed / 1000));

  int gagal = 0;
  const byte v0 = regRead(REG_VERSION);
  for (int i = 0; i < 20; i++) {
    const byte v = regRead(REG_VERSION);
    if (v == 0x00 || v == 0xFF || v != v0) gagal++;
  }
  Serial.printf("  VersionReg 0x%02X | %d/20 baca gagal\n", v0, gagal);

  antennaOn();
  regWrite(REG_RF_CFG, (regRead(REG_RF_CFG) & 0x8F) | 0x70); // RxGain 48 dB
  Serial.printf("  TxControlReg 0x%02X | RFCfgReg 0x%02X\n",
                regRead(REG_TX_CONTROL), regRead(REG_RF_CFG));

  // REQA dan WUPA bergantian: WUPA membangunkan kartu yang sudah HALT.
  const byte cmds[2] = {PICC_REQA, PICC_WUPA};
  const char *nm[2] = {"REQA", "WUPA"};

  for (int c = 0; c < 2; c++) {
    const HasilReqA h = reqaMentah(cmds[c]);
    Serial.printf("  %s: IRQ=0x%02X FIFO=%d Err=0x%02X ",
                  nm[c], h.irq, h.fifoLevel, h.errReg);
    jelaskanError(h.errReg);
    if (h.fifoLevel) {
      Serial.print(" data=");
      for (byte i = 0; i < h.fifoLevel && i < 8; i++) Serial.printf("%02X ", h.bytes[i]);
    }
    if (h.collReg & 0x3F) Serial.printf(" CollPos=%d", h.collReg & 0x3F);
    Serial.println();
    delay(300);
  }
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println();
  Serial.println("═══ TES RC522 v3 — baca mentah ═══");

  pinMode(PIN_SS, OUTPUT);
  digitalWrite(PIN_SS, HIGH);
  pinMode(PIN_RST, OUTPUT);
  digitalWrite(PIN_RST, HIGH);
  delay(50);

  SPI.begin(PIN_SCK, PIN_MISO, PIN_MOSI, PIN_SS);

  pcdReset();
  delay(100);
  Serial.printf("setelah reset, VersionReg = 0x%02X\n", regRead(REG_VERSION));

  Serial.println("\n>>> TEMPEL dan TAHAN kartu di antena sekarang <<<");
  delay(3000);

  ujiKecepatan(1000000);
  ujiKecepatan(4000000);

  Serial.println("\n═══ SELESAI — tekan EN untuk tes lagi ═══");
  Serial.println("Cara baca:");
  Serial.println("  FIFO=0 semua            : tidak ada respons (antena/kartu)");
  Serial.println("  FIFO>0 + CollErr/Parity : kartu jawab, frame rusak");
  Serial.println("  1MHz bagus, 4MHz gagal  : SPI terlalu cepat (kabel panjang)");
  Serial.println("  data 04 00 / 44 00      : ATQA MIFARE = kartu benar 13.56MHz");
}

void loop() {
  delay(5000);
}
