#!/usr/bin/env bash
# ── Buat .env root CLARA dari nilai di deploy/db/.env ───────────────────────
# Menghindari menyalin password dengan tangan (rawan salah ketik).
#
# Pemakaian:  bash deploy/db/make-root-env.sh
# Menghasilkan:  <root proyek>/.env  (mode 600, sudah di .gitignore)
set -euo pipefail
DBDIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DBDIR/../.." && pwd)"
OUT="$ROOT/.env"

[ -f "$DBDIR/.env" ] || { echo "✗ $DBDIR/.env tidak ada — jalankan setup.sh dulu"; exit 1; }
if [ -f "$OUT" ]; then
  echo "✗ $OUT sudah ada. Hapus dulu kalau memang mau dibuat ulang."
  exit 1
fi

set -a
# shellcheck disable=SC1091
. "$DBDIR/.env"
set +a

: "${CLARA_APP_PASSWORD:?CLARA_APP_PASSWORD tidak ada}"
: "${CLARA_OWNER_PASSWORD:?CLARA_OWNER_PASSWORD tidak ada}"
: "${CLARA_TEST_PASSWORD:?CLARA_TEST_PASSWORD tidak ada}"

ADMIN_PASS="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-20)"
VIEWER_PASS="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-20)"

cat > "$OUT" <<EOF
# ── CLARA — konfigurasi lokal (JANGAN commit; sudah di .gitignore) ──
# Dibuat $(date -Iseconds) dari deploy/db/.env

PORT=3001
HOST=127.0.0.1

# ── PostgreSQL ──────────────────────────────────────────────────────────────
# Runtime aplikasi: role tanpa hak DDL.
DATABASE_URL=postgres://${CLARA_APP_USER}:${CLARA_APP_PASSWORD}@127.0.0.1:5432/${POSTGRES_DB}
# Migrasi: role pemilik schema (punya DDL). Dipakai "npm run migrate" saja.
MIGRATION_DATABASE_URL=postgres://${CLARA_OWNER_USER}:${CLARA_OWNER_PASSWORD}@127.0.0.1:5432/${POSTGRES_DB}

# Folder token perangkat
DATA_DIR=./data

# ── Akun awal (dipakai HANYA saat database belum punya akun) ────────────────
# Setelah login pertama: ganti password lewat halaman Akun, lalu hapus dua baris ini.
ADMIN_PASSWORD=${ADMIN_PASS}
VIEWER_PASSWORD=${VIEWER_PASS}

# ── Tes integrasi (opsional; tanpa ini 8 tes Postgres dilewati) ─────────────
TEST_ADMIN_URL=postgres://${CLARA_TEST_USER}:${CLARA_TEST_PASSWORD}@127.0.0.1:5432/${POSTGRES_DB}
MIGRATION_URL=postgres://${CLARA_OWNER_USER}:${CLARA_OWNER_PASSWORD}@127.0.0.1:5432/${POSTGRES_DB}
APP_USER=${CLARA_APP_USER}
APP_PASS=${CLARA_APP_PASSWORD}

# ── Cookie & origin (aktifkan saat deploy lewat tunnel) ─────────────────────
# COOKIE_SECURE=1
# ALLOWED_ORIGINS=https://clara.farelfirdaus.site

# ── Kontrak HTTP lama (akan digantikan MQTT) ────────────────────────────────
# DEVICE_TOKEN=
EOF
chmod 600 "$OUT"

echo "→ $OUT dibuat (mode 600)"
echo
echo "Password admin pertama : ${ADMIN_PASS}"
echo "Password pengamat      : ${VIEWER_PASS}"
echo
echo "Langkah berikutnya:"
echo "  cd $ROOT && npm run migrate && npm start"
