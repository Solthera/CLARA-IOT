#!/usr/bin/env bash
# ── Hapus akun uji `tester` setelah spike Fase 0 lulus ──────────────────────
# Akun ini punya akses readwrite clara/# dan TIDAK boleh ada di produksi.
#
# Pemakaian:  bash deploy/mqtt/remove-tester.sh
set -euo pipefail
cd "$(dirname "$0")"

SECRETS=".secrets.txt"
[ -f "$SECRETS" ] || { echo "✗ $SECRETS tidak ada"; exit 1; }
# shellcheck disable=SC1090
source "$SECRETS"

# Idempotent: kalau sudah pernah dijalankan, akun tester sudah tidak ada.
if [ -z "${MQTT_TEST_USER:-}" ]; then
  echo "→ Akun tester sudah tidak ada di .secrets.txt — melewati penghapusan."
fi
TEST_USER="${MQTT_TEST_USER:-tester}"

echo "→ Menghapus user tester dari passwd…"
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
  mosquitto_passwd -D /work/passwd "$TEST_USER" >/dev/null 2>&1 || true
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
  sh -c "chown 1883:1883 /work/passwd && chmod 600 /work/passwd" >/dev/null

echo "→ Menghapus blok tester dari acl → acl.runtime…"
# Hapus baris `user tester` beserta topic di bawahnya.
awk '
  /^user tester$/ { skip=1; next }
  skip && /^topic / { next }
  skip && /^$/ { skip=0; next }
  { print }
' acl > /tmp/clara-acl-new
mv /tmp/clara-acl-new acl
# acl.runtime milik uid 1883 → buat ulang lewat container, jangan cp langsung.
rm -f acl.runtime
cp acl acl.runtime
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
  sh -c "chown 1883:1883 /work/acl.runtime && chmod 600 /work/acl.runtime" >/dev/null

echo "→ Menghapus password tester dari .secrets.txt…"
grep -v -E '^MQTT_TEST_' "$SECRETS" > /tmp/clara-secrets-new || true
mv /tmp/clara-secrets-new "$SECRETS"
chmod 600 "$SECRETS"

echo "→ Restart broker…"
docker restart clara-mosquitto >/dev/null
sleep 3

echo
echo "Sisa akun:"
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 sh -c "cut -d: -f1 /work/passwd" | sed 's/^/   · /'
echo
echo "Verifikasi penolakan (harus gagal):"
# `set -e` akan menghentikan skrip kalau mosquitto_pub keluar non-zero — padahal
# kegagalan itulah yang kita harapkan. Jadi `|| true` wajib ada di sini.
out=$(docker run --rm --network host eclipse-mosquitto:2 \
        mosquitto_pub -h 127.0.0.1 -p 1883 -u tester -P apapun -t clara/test -m x 2>&1 || true)
if echo "$out" | grep -qiE 'not authori|refused'; then
  echo "   ✓ akun tester sudah ditolak"
else
  echo "   ✗ PERIKSA: tester masih bisa connect — output: $out"
fi
