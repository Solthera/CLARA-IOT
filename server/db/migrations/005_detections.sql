-- ═══════════════════════════════════════════════════════════════════════════
-- 005 — Deteksi warna dari stasiun sensor (ESP1)
--
-- Kenapa tabel sendiri, bukan measurements:
--   measurements.value bertipe DOUBLE PRECISION, sedangkan hasil klasifikasi
--   warna adalah LABEL ("MERAH", "KUNING", …). Memaksakannya jadi angka
--   (mis. enum 1..11) membuat data tidak bisa dibaca orang dan berubah arti
--   setiap kali urutan kelas diubah di firmware.
--
--   Tabel ini menyimpan RAW + hasil klasifikasi berdampingan, sesuai prinsip
--   "simpan mentah, hitung turunan belakangan": kalau ambang HSV di firmware
--   diubah, deteksi lama tetap bisa diklasifikasi ulang.
--
-- Kolom kembar sengaja ada dua:
--   color_raw  = 11 kelas dari firmware (MERAH, ORANYE, KUNING, …, PINK)
--   color_bin  = 3 kelas yang benar-benar dipilah sistem (Merah/Kuning/Biru/
--                Tidak dikenal)
--   Alat hanya memilah 3 warna, tapi firmware sanggup membedakan 11. Menyimpan
--   keduanya membuat laporan bisa menunjukkan kemampuan sensor yang sebenarnya.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS detections (
  id         BIGSERIAL   PRIMARY KEY,
  device_id  TEXT        NOT NULL,
  ts         TIMESTAMPTZ NOT NULL,
  -- Nilai kanal setelah normalisasi putih, dalam 0..255 (hasil keByte di firmware).
  red        SMALLINT    CHECK (red   BETWEEN 0 AND 255),
  green      SMALLINT    CHECK (green BETWEEN 0 AND 255),
  blue       SMALLINT    CHECK (blue  BETWEEN 0 AND 255),
  color_raw  TEXT        NOT NULL,
  color_bin  TEXT        NOT NULL
             CHECK (color_bin IN ('Merah', 'Kuning', 'Biru', 'Hijau', 'Hitam', 'Tidak dikenal')),
  -- Langkah auto-exposure yang dipakai saat membaca (0..4). Berguna saat
  -- menelusuri kenapa satu objek terbaca beda dari objek yang sama.
  exposure   SMALLINT,
  source     TEXT        NOT NULL DEFAULT 'device'
             CHECK (source IN ('device', 'import')),
  -- Kunci dedupe: perangkat mengirim ulang kalau ACK hilang, dan dua baris
  -- identik tidak menambah informasi apa pun.
  CONSTRAINT detections_unique UNIQUE (device_id, ts)
);

CREATE INDEX IF NOT EXISTS detections_recent ON detections (ts DESC);
CREATE INDEX IF NOT EXISTS detections_bin ON detections (color_bin, ts DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON detections TO clara_app;
GRANT USAGE, SELECT ON SEQUENCE detections_id_seq TO clara_app;
