#!/usr/bin/env bash
# ── Tes lokal mosquitto CLARA (dijalankan di farel-server) ───────────────────
# Memverifikasi tiga hal:
#   1. anonymous DITOLAK
#   2. backend bisa subscribe clara/esp2/event
#   3. ACL ditegakkan (esp2 tidak boleh menulis topik backend)
#
# Pemakaian:  bash deploy/mqtt/test/local-check.sh
# Password dibaca dari deploy/mqtt/.secrets.txt
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

SECRETS=".secrets.txt"
[ -f "$SECRETS" ] || { echo "✗ $SECRETS tidak ada — jalankan setup dulu"; exit 1; }
# shellcheck disable=SC1090
source "$SECRETS"

PASS=0; FAIL=0
ok()   { echo "  ✓ $1"; PASS=$((PASS+1)); }
bad()  { echo "  ✗ $1"; FAIL=$((FAIL+1)); }
hdr()  { echo; echo "── $1"; }

M() { docker run --rm --network host eclipse-mosquitto:2 "$@" 2>&1; }

hdr "1. Broker hidup?"
if docker ps --format '{{.Names}}' | grep -q '^clara-mosquitto$'; then
  ok "container clara-mosquitto jalan"
else
  bad "container clara-mosquitto TIDAK jalan"
  exit 1
fi

hdr "2. Anonymous harus DITOLAK"
out=$(M mosquitto_pub -h 127.0.0.1 -p 1883 -t clara/test -m hello)
if echo "$out" | grep -qiE 'not authori|refused|connack'; then
  ok "anonymous ditolak ($(echo "$out" | head -1))"
else
  bad "anonymous TIDAK ditolak — periksa allow_anonymous"
fi

hdr "3. Auth benar harus DITERIMA"
out=$(M mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_TEST_USER" -P "$MQTT_TEST_PASS" \
        -t clara/test/ping -m ok -q 1)
if [ -z "$out" ]; then ok "publish dengan auth berhasil"; else bad "publish gagal: $out"; fi

hdr "4. Round-trip event (backend subscribe, tester publish)"
tmp=$(mktemp)
M mosquitto_sub -h 127.0.0.1 -p 1883 -u "$MQTT_TEST_USER" -P "$MQTT_TEST_PASS" \
   -t 'clara/esp2/event' -C 1 -W 5 >"$tmp" &
sub=$!
sleep 1
M mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_TEST_USER" -P "$MQTT_TEST_PASS" \
   -t clara/esp2/event -q 1 \
   -m '{"eid":"test-1","seq":1,"col":"red","ok":true}' >/dev/null
wait $sub 2>/dev/null
if grep -q '"eid":"test-1"' "$tmp"; then ok "pesan round-trip diterima"; else bad "pesan tidak diterima"; fi
rm -f "$tmp"

hdr "5. ACL: esp2 tidak boleh publish ke topik backend"
# Catatan: pada MQTT 3.1.1, publish yang ditolak ACL DIBUANG DIAM-DIAM — tidak ada
# error yang dikembalikan ke publisher. Jadi satu-satunya cara memverifikasi adalah
# menaruh subscriber sah di topik itu dan memastikan TIDAK ADA pesan yang masuk.
tmp=$(mktemp)
M mosquitto_sub -h 127.0.0.1 -p 1883 -u "$MQTT_TEST_USER" -P "$MQTT_TEST_PASS" \
   -t 'clara/backend/health' -C 1 -W 4 >"$tmp" 2>&1 &
sub=$!
sleep 1.5
M mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_ESP2_USER" -P "$MQTT_ESP2_PASS" \
   -t clara/backend/health -q 1 -m '{"db":true}' >/dev/null
wait $sub 2>/dev/null
if grep -q '"db"' "$tmp"; then
  bad "esp2 BERHASIL publish ke topik backend — ACL bocor"
else
  ok "esp2 ditolak (subscriber tidak menerima apa pun)"
fi
rm -f "$tmp"

hdr "5b. Kontrol positif: backend BOLEH publish ke topik backend"
tmp=$(mktemp)
M mosquitto_sub -h 127.0.0.1 -p 1883 -u "$MQTT_TEST_USER" -P "$MQTT_TEST_PASS" \
   -t 'clara/backend/health' -C 1 -W 5 >"$tmp" 2>&1 &
sub=$!
sleep 1.5
M mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_BACKEND_USER" -P "$MQTT_BACKEND_PASS" \
   -t clara/backend/health -q 1 -m '{"db":"probe"}' >/dev/null
wait $sub 2>/dev/null
if grep -q 'probe' "$tmp"; then ok "backend dapat publish (ACL tidak terlalu ketat)"; else bad "backend gagal publish — ACL terlalu ketat"; fi
rm -f "$tmp"

hdr "6. WebSocket listener hidup?"
if M mosquitto_pub -h 127.0.0.1 -p 9001 -u "$MQTT_TEST_USER" -P "$MQTT_TEST_PASS" \
      -t clara/test/ws -m ws-probe -q 0 2>&1 | grep -qiE 'websocket|unsupported'; then
  ok "port 9001 menerima koneksi (mosquitto_pub tidak bisa WS — ini normal)"
else
  ss -ltn | grep -q '127.0.0.1:9001' && ok "port 9001 listening" || bad "port 9001 tidak listening"
fi

echo
echo "══════════════════════════════════"
echo "  lulus: $PASS   gagal: $FAIL"
echo "══════════════════════════════════"
[ "$FAIL" -eq 0 ]
