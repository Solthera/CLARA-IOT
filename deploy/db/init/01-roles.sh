#!/bin/bash
# ── Init Postgres CLARA ──────────────────────────────────────────────────────
# Dijalankan OTOMATIS oleh image postgres SEKALI saat folder data masih kosong.
# Kalau nanti mengubah file ini, isinya TIDAK akan jalan lagi pada volume yang
# sudah ada — jalankan manual: docker exec -i clara-postgres psql -U <admin> -d clara < 01-roles.sql
#
# Membuat dua role dengan hak berbeda:
#   clara_owner : pemilik schema, dipakai untuk migrasi/DDL
#   clara_app   : runtime aplikasi, TIDAK boleh DDL
set -euo pipefail

: "${CLARA_OWNER_PASSWORD:?CLARA_OWNER_PASSWORD belum diisi}"
: "${CLARA_APP_PASSWORD:?CLARA_APP_PASSWORD belum diisi}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-SQL
  -- Role pemilik: untuk migrasi (CREATE/ALTER TABLE).
  CREATE ROLE clara_owner LOGIN PASSWORD '${CLARA_OWNER_PASSWORD}';
  -- Role runtime: aplikasi. Tidak diberi hak DDL.
  CREATE ROLE clara_app   LOGIN PASSWORD '${CLARA_APP_PASSWORD}';

  -- Beri hak memiliki schema public kepada clara_owner.
  ALTER SCHEMA public OWNER TO clara_owner;

  -- Aplikasi boleh memakai schema, tapi tidak boleh membuat objek baru.
  GRANT USAGE ON SCHEMA public TO clara_app;
  -- Hak baca/tulis pada objek yang dibuat clara_owner (berlaku untuk objek lama).
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO clara_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO clara_app;

  -- Dan otomatis untuk objek yang dibuat kemudian oleh clara_owner.
  ALTER DEFAULT PRIVILEGES FOR ROLE clara_owner IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO clara_app;
  ALTER DEFAULT PRIVILEGES FOR ROLE clara_owner IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO clara_app;

  -- clara_app TIDAK diberi CREATE on schema public → tidak bisa DDL.
  REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL

echo "[init] role clara_owner + clara_app siap; clara_app tanpa hak DDL"
