#!/usr/bin/env bash
# Kirim satu pembacaan telemetri sebagai ESP1, lalu tampilkan efeknya.
# Pemakaian: bash test/telemetry.sh
set -uo pipefail
cd "$(dirname "$0")/.."
set -a && . .secrets.txt && set +a

TS=$(date +%s%3N)
PAYLOAD="{\"device_id\":\"CLARA-ESP1\",\"ts\":$TS,\"r\":210,\"g\":40,\"b\":55,\"color_raw\":\"MERAH\",\"exposure\":2,\"counts\":{\"merah\":12,\"kuning\":9,\"biru\":7}}"

echo "payload: $PAYLOAD"
echo
echo "--- kontrol: backend benar-benar bisa membaca topik ini? ---"
out=/tmp/telem_$$.txt
timeout 10 docker run --rm --network host eclipse-mosquitto:2 \
  sh -c "mosquitto_sub -h 127.0.0.1 -p 1883 -u '$MQTT_BACKEND_USER' -P '$MQTT_BACKEND_PASS' -t clara/esp1/telemetry -C 1 -W 4" > "$out" 2>&1 &
subpid=$!
sleep 1.5
docker run --rm --network host eclipse-mosquitto:2 \
  sh -c "mosquitto_pub -h 127.0.0.1 -p 1883 -u '$MQTT_ESP1_USER' -P '$MQTT_ESP1_PASS' -t clara/esp1/telemetry -q 1 -m '$PAYLOAD'"
wait $subpid 2>/dev/null
echo "diterima backend: $(cat "$out" 2>/dev/null || echo '(kosong)')"
rm -f "$out"
