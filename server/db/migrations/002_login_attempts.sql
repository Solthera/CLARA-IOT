-- ═══════════════════════════════════════════════════════════════════════════
-- 002 — percobaan login (Fase D-4)
-- Rate limit dipindah dari Map di memori ke database, supaya restart server
-- tidak mereset penghitung percobaan.
--
-- Dihitung per IP DAN per username: penyerang dengan banyak IP tidak bisa
-- menyasar satu akun tanpa batas.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS login_attempts (
  id          BIGSERIAL PRIMARY KEY,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip          INET,
  username    TEXT,
  method      TEXT NOT NULL CHECK (method IN ('password', 'rfid')),
  success     BOOLEAN NOT NULL
);

CREATE INDEX IF NOT EXISTS login_attempts_window ON login_attempts (at DESC);
CREATE INDEX IF NOT EXISTS login_attempts_ip ON login_attempts (ip, at DESC);
CREATE INDEX IF NOT EXISTS login_attempts_user ON login_attempts (username, at DESC);
