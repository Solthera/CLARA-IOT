-- ═══════════════════════════════════════════════════════════════════════════
-- 004 — RFID: kartu terdaftar + log tap
--
-- Kenapa dua tabel:
--   rfid_cards  = daftar putih (siapa yang boleh masuk). Ditulis lewat halaman
--                 admin, BUKAN lewat perangkat.
--   rfid_taps   = catatan setiap tap, termasuk yang DITOLAK. Ini yang membuat
--                 pertanyaan "siapa menempel kartu jam 14:03?" bisa dijawab,
--                 dan yang membuktikan percobaan akses tidak sah.
--
-- UID disimpan TANPA titik dua dan huruf besar, supaya "aa:bb:cc:dd",
-- "AA-BB-CC-DD", dan "AABBCCDD" dianggap kartu yang sama. Normalisasi dilakukan
-- di aplikasi (server/domain.mjs: normUid) dan diperkuat CHECK di sini.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS rfid_cards (
  uid         TEXT        PRIMARY KEY CHECK (uid ~ '^[0-9A-F]{4,32}$'),
  label       TEXT        NOT NULL DEFAULT '',
  -- Role yang diberikan saat kartu ini dipakai. Tidak otomatis menjadi sesi
  -- web; ini untuk absensi/otorisasi alat.
  role        TEXT        NOT NULL DEFAULT 'operator'
              CHECK (role IN ('admin', 'operator', 'viewer')),
  active      BOOLEAN     NOT NULL DEFAULT true,
  -- Jejak siapa yang mendaftarkan (NULL = didaftarkan lewat seed/CLI).
  created_by  BIGINT      REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS rfid_cards_active ON rfid_cards (active) WHERE active;

CREATE TABLE IF NOT EXISTS rfid_taps (
  id         BIGSERIAL PRIMARY KEY,
  ts         TIMESTAMPTZ NOT NULL DEFAULT now(),
  uid        TEXT        NOT NULL,
  device_id  TEXT        NOT NULL DEFAULT 'CLARA-ESP1',
  -- Hasil keputusan: 'granted' | 'denied' | 'unknown' | 'inactive'
  result     TEXT        NOT NULL
             CHECK (result IN ('granted', 'denied', 'unknown', 'inactive')),
  label      TEXT        NOT NULL DEFAULT '',
  -- Nomor permintaan dari perangkat (rid), untuk mencocokkan dengan balasan.
  rid        BIGINT,
  source     TEXT        NOT NULL DEFAULT 'device'
             CHECK (source IN ('device', 'manual'))
);

CREATE INDEX IF NOT EXISTS rfid_taps_recent ON rfid_taps (ts DESC);
CREATE INDEX IF NOT EXISTS rfid_taps_uid ON rfid_taps (uid, ts DESC);

-- Satu rid hanya boleh diproses sekali per perangkat. Ini yang mencegah
-- double-tap saat perangkat mengirim ulang karena balasan hilang.
CREATE UNIQUE INDEX IF NOT EXISTS rfid_taps_rid ON rfid_taps (device_id, rid)
  WHERE rid IS NOT NULL;

-- ═══════════════════════════════════════════════════════════════════════════
-- Izin: clara_app sudah mendapat DML lewat 003 (ALTER DEFAULT PRIVILEGES),
-- tapi ALTER DEFAULT PRIVILEGES hanya berlaku untuk objek yang dibuat SETELAH
-- perintah itu dijalankan oleh role yang sama. Karena migrasi ini juga
-- dijalankan clara_owner, grant otomatis sudah aktif — GRANT eksplisit di
-- bawah hanya jaring pengaman kalau urutan migrasi berubah.
-- ═══════════════════════════════════════════════════════════════════════════
GRANT SELECT, INSERT, UPDATE, DELETE ON rfid_cards TO clara_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON rfid_taps  TO clara_app;
GRANT USAGE, SELECT ON SEQUENCE rfid_taps_id_seq TO clara_app;
