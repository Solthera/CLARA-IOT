#!/usr/bin/env bash
# ── Setup Postgres CLARA ────────────────────────────────────────────────────
# Membuat .env berisi password acak, lalu menyalakan container.
#
# Idempotent: kalau .env sudah ada, password yang tersimpan dipakai ulang.
# PENTING: kalau folder data/ sudah ada (database sudah pernah dibuat), mengubah
# password di .env TIDAK mengubah password di dalam Postgres. Untuk reset,
# hentikan container lalu hapus folder data/ (data hilang).
set -euo pipefail
cd "$(dirname "$0")"

ENVFILE=".env"
DB_NAME="${POSTGRES_DB:-clara}"
ADMIN_USER="${POSTGRES_ADMIN_USER:-clara_admin}"

if [ -f "$ENVFILE" ]; then
  echo "→ $ENVFILE sudah ada, memakai password yang tersimpan."
else
  ADMIN_PASS=$(openssl rand -base64 32 | tr -d '/+=' | cut -c1-32)
  OWNER_PASS=$(openssl rand -base64 32 | tr -d '/+=' | cut -c1-32)
  APP_PASS=$(openssl rand -base64 32 | tr -d '/+=' | cut -c1-32)
  cat > "$ENVFILE" <<EOF
# Postgres CLARA — dibuat $(date -Iseconds)
# JANGAN commit file ini.
POSTGRES_DB=$DB_NAME
POSTGRES_ADMIN_USER=$ADMIN_USER
POSTGRES_ADMIN_PASSWORD=$ADMIN_PASS

# clara_owner: dipakai migrasi (punya hak DDL)
CLARA_OWNER_USER=clara_owner
CLARA_OWNER_PASSWORD=$OWNER_PASS

# clara_app: dipakai backend saat runtime (TANPA hak DDL)
CLARA_APP_USER=clara_app
CLARA_APP_PASSWORD=$APP_PASS
EOF
  chmod 600 "$ENVFILE"
  echo "→ $ENVFILE dibuat (mode 600)."
fi

# shellcheck disable=SC1090
source "$ENVFILE"

echo "→ Menyalakan container…"
docker compose up -d

echo "→ Menunggu healthy…"
for i in $(seq 1 30); do
  status=$(docker inspect clara-postgres --format '{{.State.Health.Status}}' 2>/dev/null || echo "starting")
  [ "$status" = "healthy" ] && break
  sleep 2
done
echo "→ status: $(docker inspect clara-postgres --format '{{.State.Health.Status}}')"

echo
echo "Role di database:"
docker exec clara-postgres psql -U "$POSTGRES_ADMIN_USER" -d "$POSTGRES_DB" -tAc \
  "SELECT rolname FROM pg_roles WHERE rolname LIKE 'clara%' ORDER BY 1;" | sed 's/^/   · /'

echo
echo "DATABASE_URL untuk backend (jalankan di host):"
echo "   postgres://${CLARA_APP_USER}:***@127.0.0.1:5432/${POSTGRES_DB}"
echo "Password ada di $PWD/$ENVFILE"
