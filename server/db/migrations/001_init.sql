-- ═══════════════════════════════════════════════════════════════════════════
-- CLARA — skema awal (Postgres)
-- Dijalankan oleh server/db/migrate.mjs memakai role clara_owner (punya DDL).
--
-- Catatan desain:
--  * Skema ini MEMPERTAHANKAN bentuk data yang sudah dipakai UI sekarang
--    (measurements/cycles/events/commands/settings), supaya Fase A tidak
--    merusak halaman yang sudah jalan.
--  * Normalisasi ke runs/zone_readings/power_samples = migrasi lanjutan,
--    karena mengubah kontrak API dan butuh perubahan frontend.
--  * `users.password` diganti `password_hash` (nama lebih jujur).
--  * `sessions.expires` (epoch ms) diganti `expires_at TIMESTAMPTZ`.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  username      TEXT        NOT NULL UNIQUE,
  password_hash TEXT        NOT NULL,
  role          TEXT        NOT NULL CHECK (role IN ('admin', 'operator', 'viewer')),
  display_name  TEXT        NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT        PRIMARY KEY,
  user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions (expires_at);

-- Pengukuran: satu baris = satu nilai sensor pada satu waktu.
-- Unique key mencegah duplikasi saat import/firmware retry.
CREATE TABLE IF NOT EXISTS measurements (
  id        BIGSERIAL PRIMARY KEY,
  device_id TEXT             NOT NULL,
  sensor_id TEXT             NOT NULL,
  value     DOUBLE PRECISION NOT NULL,
  unit      TEXT             NOT NULL,
  timestamp TIMESTAMPTZ      NOT NULL,
  source    TEXT             NOT NULL CHECK (source IN ('simulator', 'device', 'import')),
  CONSTRAINT measurements_unique UNIQUE (device_id, sensor_id, timestamp, source)
);
CREATE INDEX IF NOT EXISTS measurements_lookup ON measurements (source, sensor_id, timestamp DESC);

-- Log aktivitas / notifikasi
CREATE TABLE IF NOT EXISTS events (
  id        BIGSERIAL PRIMARY KEY,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  source    TEXT        NOT NULL,
  level     TEXT        NOT NULL,
  title     TEXT        NOT NULL,
  detail    TEXT        NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS events_level ON events (level, id DESC);

CREATE TABLE IF NOT EXISTS notification_reads (
  user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, event_id)
);

-- Siklus pemilahan
CREATE TABLE IF NOT EXISTS cycles (
  id          BIGSERIAL PRIMARY KEY,
  timestamp   TIMESTAMPTZ NOT NULL DEFAULT now(),
  source      TEXT        NOT NULL,
  category    TEXT        NOT NULL,
  duration    DOUBLE PRECISION NOT NULL,
  status      TEXT        NOT NULL CHECK (status IN ('completed', 'failed')),
  disposition TEXT        NOT NULL DEFAULT 'sorted' CHECK (disposition IN ('sorted', 'rejected'))
);
CREATE INDEX IF NOT EXISTS cycles_lookup ON cycles (source, timestamp DESC);

-- Antrean perintah (web → perangkat)
CREATE TABLE IF NOT EXISTS commands (
  id         BIGSERIAL PRIMARY KEY,
  timestamp  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source     TEXT        NOT NULL,
  user_id    BIGINT      REFERENCES users(id),
  type       TEXT        NOT NULL,
  payload    TEXT        NOT NULL DEFAULT '{}',
  status     TEXT        NOT NULL DEFAULT 'pending',
  message    TEXT        NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS commands_pending ON commands (source, status);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
