#!/usr/bin/env bash
# ── Backup Postgres CLARA ───────────────────────────────────────────────────
# pg_dump format custom (-Fc) → bisa dipulihkan selektif dengan pg_restore.
#
# Pemakaian:  bash deploy/db/backup.sh
# Cron harian (contoh, jam 02:30):
#   30 2 * * * cd /home/farel/CLARA-IOT/deploy/db && bash backup.sh >> backups/backup.log 2>&1
#
# Retensi: 7 harian + 4 mingguan (Minggu disimpan sebagai *.weekly.dump).
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
source .env

OUT="backups"
mkdir -p "$OUT"
STAMP=$(date +%Y%m%d-%H%M%S)
DAY=$(date +%u)          # 7 = Minggu
FILE="$OUT/${POSTGRES_DB}-${STAMP}.dump"

echo "[$(date -Iseconds)] dump → $FILE"
docker exec clara-postgres pg_dump \
  -U "$POSTGRES_ADMIN_USER" -d "$POSTGRES_DB" \
  --format=custom --no-owner --no-privileges > "$FILE"

SIZE=$(du -h "$FILE" | cut -f1)
echo "[$(date -Iseconds)] selesai ($SIZE)"

# Verifikasi dump bisa dibaca (jangan anggap sukses hanya karena file ada).
if docker exec -i clara-postgres pg_restore --list > /dev/null < "$FILE"; then
  echo "[$(date -Iseconds)] verifikasi: dump valid"
else
  echo "[$(date -Iseconds)] PERINGATAN: dump tidak bisa dibaca pg_restore"
  exit 1
fi

# Simpan sebagai mingguan kalau hari Minggu
if [ "$DAY" = "7" ]; then
  cp "$FILE" "$OUT/${POSTGRES_DB}-${STAMP}.weekly.dump"
  echo "[$(date -Iseconds)] juga disimpan sebagai mingguan"
fi

# Retensi: harian 7 file terbaru, mingguan 4 file terbaru
cleanup() { # pola jumlah
  local pattern="$1" keep="$2"
  local files
  files=$(ls -1t $OUT/$pattern 2>/dev/null | tail -n +$((keep + 1)) || true)
  [ -n "$files" ] && echo "$files" | while read -r f; do rm -f "$f"; echo "  hapus $f"; done
}
cleanup "${POSTGRES_DB}-*.dump" 7
cleanup "${POSTGRES_DB}-*.weekly.dump" 4

echo "[$(date -Iseconds)] selesai. isi folder backup:"
ls -lh "$OUT" | tail -n +2 | awk '{print "  ", $9, $5}'
