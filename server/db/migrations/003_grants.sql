-- ═══════════════════════════════════════════════════════════════════════════
-- 003 — hak akses role runtime
--
-- Dijalankan sebagai clara_owner (pemilik schema), jadi `ALTER DEFAULT PRIVILEGES
-- FOR ROLE clara_owner` sah di sini. Kalau dijalankan oleh role lain, Postgres
-- menolak dengan "must be able to SET ROLE".
--
-- Tujuan: clara_app boleh baca/tulis data, TAPI tidak boleh CREATE/ALTER/DROP.
-- ═══════════════════════════════════════════════════════════════════════════

GRANT USAGE ON SCHEMA public TO clara_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO clara_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO clara_app;

-- Objek yang dibuat clara_owner setelah migrasi ini juga otomatis bisa diakses.
ALTER DEFAULT PRIVILEGES FOR ROLE clara_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO clara_app;
ALTER DEFAULT PRIVILEGES FOR ROLE clara_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO clara_app;

-- Pastikan aplikasi tidak bisa membuat objek baru di schema public.
REVOKE CREATE ON SCHEMA public FROM clara_app;
