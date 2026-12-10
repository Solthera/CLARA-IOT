#!/usr/bin/env bash
# Kirim tap uji sebagai ESP1 dan tunggu balasannya.
# Pemakaian: bash test/tap.sh <rid> <uid>
set -uo pipefail
cd "$(dirname "$0")/.."
set -a && . .secrets.txt && set +a

rid="${1:?butuh rid}"
uid="${2:?butuh uid}"
IMAGE=eclipse-mosquitto:2
out=/tmp/tap_b_$$.txt

# Subscriber dulu, baru publish: kalau urutannya dibalik, balasan bisa lewat
# sebelum ada yang mendengarkan.
timeout 12 docker run --rm --network host $IMAGE \
  sh -c "mosquitto_sub -h 127.0.0.1 -p 1883 -u '$MQTT_ESP1_USER' -P '$MQTT_ESP1_PASS' -t clara/esp1/rfid/result -C 1 -W 8" > "$out" 2>&1 &
subpid=$!
sleep 1.5
docker run --rm --network host $IMAGE \
  sh -c "mosquitto_pub -h 127.0.0.1 -p 1883 -u '$MQTT_ESP1_USER' -P '$MQTT_ESP1_PASS' -t clara/esp1/rfid -q 1 -m '{\"rid\":$rid,\"uid\":\"$uid\",\"device_id\":\"CLARA-ESP1\"}'"
wait $subpid 2>/dev/null
printf "rid=%-4s uid=%-14s -> %s\n" "$rid" "$uid" "$(cat "$out" 2>/dev/null || echo '(tanpa balasan)')"
rm -f "$out"
