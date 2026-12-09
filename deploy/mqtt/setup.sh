#!/usr/bin/env bash
# ── Setup kredensial mosquitto CLARA ────────────────────────────────────────
# Membuat tiga akun: esp2, backend, tester.
# Password dibuat acak dan disimpan di .secrets.txt (JANGAN commit).
#
# Pemakaian:  bash deploy/mqtt/setup.sh
set -euo pipefail
cd "$(dirname "$0")"

SECRETS=".secrets.txt"

if [ -f "$SECRETS" ]; then
  echo "→ $SECRETS sudah ada, memakai password yang tersimpan."
  # shellcheck disable=SC1090
  source "$SECRETS"
else
  ESP2_PASS=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)
  BACKEND_PASS=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)
  TEST_PASS=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)
  cat > "$SECRETS" <<EOF
# Password MQTT CLARA — dibuat $(date -Iseconds)
# HAPUS akun 'tester' setelah spike Fase 0 selesai.
MQTT_ESP2_USER=esp2
MQTT_ESP2_PASS=$ESP2_PASS
MQTT_BACKEND_USER=backend
MQTT_BACKEND_PASS=$BACKEND_PASS
MQTT_TEST_USER=tester
MQTT_TEST_PASS=$TEST_PASS
EOF
  chmod 600 "$SECRETS"
  echo "→ $SECRETS dibuat (mode 600)."
fi

# shellcheck disable=SC1090
source "$SECRETS"

echo "→ Membuat file passwd mosquitto…"
rm -f passwd

mk() { # user pass ; -c hanya pada pemanggilan pertama
  local flag="$1" user="$2" pass="$3"
  docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
    mosquitto_passwd $flag -b /work/passwd "$user" "$pass" >/dev/null
}

mk -c "$MQTT_ESP2_USER"   "$MQTT_ESP2_PASS"
mk ""  "$MQTT_BACKEND_USER" "$MQTT_BACKEND_PASS"
mk ""  "$MQTT_TEST_USER"    "$MQTT_TEST_PASS"

# File dibuat sebagai root di dalam container → samakan dengan user mosquitto
# (uid 1883). Versi mosquitto berikutnya MENOLAK file yang world-readable,
# jadi permission ini bukan kosmetik.
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
  sh -c "chown 1883:1883 /work/passwd && chmod 600 /work/passwd" >/dev/null
# acl adalah file sumber yang di-commit → biarkan milik host user.
# Tapi mosquitto menolak file world-readable, jadi buat salinan runtime
# (acl.runtime) dengan permission yang dia mau.
cp acl acl.runtime
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
  sh -c "chown 1883:1883 /work/acl.runtime && chmod 600 /work/acl.runtime" >/dev/null

echo "→ Akun terdaftar:"
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
  sh -c "cut -d: -f1 /work/passwd" | sed 's/^/   · /'

echo
echo "Selesai. Password ada di $PWD/$SECRETS"
echo "Jalankan:  docker compose up -d && bash test/local-check.sh"
