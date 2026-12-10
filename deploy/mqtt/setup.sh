#!/usr/bin/env bash
# ── Setup kredensial mosquitto CLARA ────────────────────────────────────────
# Membuat akun produksi: esp2 (perangkat) dan backend (collector + API).
# Password dibuat acak dan disimpan di .secrets.txt (JANGAN commit).
#
# Akun uji `tester` TIDAK dibuat di sini. Untuk spike manual, tambahkan sendiri
# lalu hapus dengan remove-tester.sh.
#
# Idempotent: aman dijalankan berulang. `passwd` selalu dibuat ulang dari
# .secrets.txt, jadi jalankan ini setiap kali `.secrets.txt` berubah.
#
# Pemakaian:  bash deploy/mqtt/setup.sh
set -euo pipefail
cd "$(dirname "$0")"

SECRETS=".secrets.txt"

if [ -f "$SECRETS" ]; then
  echo "→ $SECRETS sudah ada, memakai password yang tersimpan."
  # Tambahkan kredensial esp1 kalau file dibuat sebelum ESP1 ada (idempoten).
  if ! grep -q '^MQTT_ESP1_PASS=' "$SECRETS"; then
    echo "→ Menambahkan kredensial esp1 ke $SECRETS (file versi lama)."
    ESP1_PASS=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)
    printf 'MQTT_ESP1_USER=esp1\nMQTT_ESP1_PASS=%s\n' "$ESP1_PASS" >> "$SECRETS"
  fi
else
  ESP1_PASS=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)
  ESP2_PASS=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)
  BACKEND_PASS=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)
  cat > "$SECRETS" <<EOF
# Password MQTT CLARA — dibuat $(date -Iseconds)
# JANGAN commit file ini. Regenerate: hapus file lalu jalankan setup.sh lagi.
MQTT_ESP1_USER=esp1
MQTT_ESP1_PASS=$ESP1_PASS
MQTT_ESP2_USER=esp2
MQTT_ESP2_PASS=$ESP2_PASS
MQTT_BACKEND_USER=backend
MQTT_BACKEND_PASS=$BACKEND_PASS
EOF
  chmod 600 "$SECRETS"
  echo "→ $SECRETS dibuat (mode 600)."
fi

# shellcheck disable=SC1090
source "$SECRETS"

# `set -u` + variabel yang mungkin belum ada di file lama
: "${MQTT_ESP1_USER:?MQTT_ESP1_USER tidak ada di .secrets.txt}"
: "${MQTT_ESP1_PASS:?MQTT_ESP1_PASS tidak ada di .secrets.txt}"
: "${MQTT_ESP2_USER:?MQTT_ESP2_USER tidak ada di .secrets.txt}"
: "${MQTT_ESP2_PASS:?MQTT_ESP2_PASS tidak ada di .secrets.txt}"
: "${MQTT_BACKEND_USER:?MQTT_BACKEND_USER tidak ada di .secrets.txt}"
: "${MQTT_BACKEND_PASS:?MQTT_BACKEND_PASS tidak ada di .secrets.txt}"

echo "→ Membuat file passwd mosquitto…"
rm -f passwd

mk() { # flag user pass ; -c hanya pada pemanggilan pertama
  local flag="$1" user="$2" pass="$3"
  docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
    mosquitto_passwd $flag -b /work/passwd "$user" "$pass" >/dev/null
}

mk -c "$MQTT_ESP1_USER"    "$MQTT_ESP1_PASS"
mk ""  "$MQTT_ESP2_USER"    "$MQTT_ESP2_PASS"
mk ""  "$MQTT_BACKEND_USER" "$MQTT_BACKEND_PASS"

# File dibuat sebagai root di dalam container → samakan dengan user mosquitto
# (uid 1883). Versi mosquitto berikutnya MENOLAK file yang world-readable,
# jadi permission ini bukan kosmetik.
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
  sh -c "chown 1883:1883 /work/passwd && chmod 600 /work/passwd" >/dev/null

# `acl` adalah file sumber yang di-commit (milik host user, supaya bisa di-commit).
# Container butuh salinan ber-permission 600 milik uid 1883 → acl.runtime.
rm -f acl.runtime
cp acl acl.runtime
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
  sh -c "chown 1883:1883 /work/acl.runtime && chmod 600 /work/acl.runtime" >/dev/null

echo "→ Akun terdaftar:"
docker run --rm -u root -v "$PWD:/work" eclipse-mosquitto:2 \
  sh -c "cut -d: -f1 /work/passwd" | sed 's/^/   · /'

echo
echo "Selesai. Password ada di $PWD/$SECRETS"
echo "Jalankan:  docker restart clara-mosquitto && bash test/local-check.sh"
