#!/usr/bin/env bash
# ── Tes lokal mosquitto CLARA (dijalankan di farel-server) ───────────────────
# Memakai AKUN PRODUKSI (esp2, backend) — tidak butuh akun tester.
#
# Memverifikasi:
#   1. broker hidup
#   2. anonymous DITOLAK
#   3. auth benar DITERIMA
#   4. round-trip esp2 → backend (data naik)
#   5. ACL: esp2 TIDAK boleh publish ke topik backend
#   6. kontrol positif: backend BOLEH publish ke topik backend
#   7. ACL: backend TIDAK boleh memalsukan status esp2
#   8. listener WebSocket 9001 hidup
#
# Pemakaian:  bash deploy/mqtt/test/local-check.sh
# Password dibaca dari deploy/mqtt/.secrets.txt
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

SECRETS=".secrets.txt"
[ -f "$SECRETS" ] || { echo "✗ $SECRETS tidak ada — jalankan setup.sh dulu"; exit 1; }
# shellcheck disable=SC1090
source "$SECRETS"

PASS=0; FAIL=0
ok()  { echo "  ✓ $1"; PASS=$((PASS+1)); }
bad() { echo "  ✗ $1"; FAIL=$((FAIL+1)); }
hdr() { echo; echo "── $1"; }

M() { docker run --rm --network host eclipse-mosquitto:2 "$@" 2>&1; }

# Subscriber sah (backend) menangkap 1 pesan pada topik, dibatasi waktu.
subscribe_once() { # topic detik
  M mosquitto_sub -h 127.0.0.1 -p 1883 \
    -u "$MQTT_BACKEND_USER" -P "$MQTT_BACKEND_PASS" \
    -t "$1" -C 1 -W "$2"
}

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
  ok "anonymous ditolak"
else
  bad "anonymous TIDAK ditolak — periksa allow_anonymous"
fi

hdr "3. Auth benar harus DITERIMA"
out=$(M mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_BACKEND_USER" -P "$MQTT_BACKEND_PASS" \
        -t clara/backend/health -m '{"db":"probe"}' -q 1)
if [ -z "$out" ]; then ok "publish dengan auth berhasil"; else bad "publish gagal: $out"; fi

hdr "4. Round-trip: esp2 publish event → backend terima"
( subscribe_once 'clara/esp2/event' 6 >/tmp/clara-rt.txt 2>&1 & )
sleep 1.5
M mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_ESP2_USER" -P "$MQTT_ESP2_PASS" \
  -t clara/esp2/event -q 1 -m '{"eid":"rt-1","seq":1,"col":"red","ok":true}' >/dev/null
sleep 4
if grep -q '"eid":"rt-1"' /tmp/clara-rt.txt; then ok "event esp2 diterima backend"; else bad "event tidak diterima"; fi
rm -f /tmp/clara-rt.txt

hdr "5. ACL: esp2 TIDAK boleh publish ke topik backend"
# MQTT 3.1.1 membuang publish yang ditolak TANPA error ke publisher.
# Satu-satunya verifikasi: subscriber sah tidak menerima apa pun.
( subscribe_once 'clara/backend/health' 4 >/tmp/clara-acl1.txt 2>&1 & )
sleep 1.5
M mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_ESP2_USER" -P "$MQTT_ESP2_PASS" \
  -t clara/backend/health -q 1 -m '{"db":"LEAK"}' >/dev/null
sleep 3
if grep -q 'LEAK' /tmp/clara-acl1.txt; then bad "BOCOR: esp2 bisa menulis topik backend"; else ok "esp2 ditolak"; fi
rm -f /tmp/clara-acl1.txt

hdr "6. Kontrol positif: backend BOLEH publish ke topik backend"
( subscribe_once 'clara/backend/health' 5 >/tmp/clara-acl2.txt 2>&1 & )
sleep 1.5
M mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_BACKEND_USER" -P "$MQTT_BACKEND_PASS" \
  -t clara/backend/health -q 1 -m '{"db":"PROBE"}' >/dev/null
sleep 4
if grep -q 'PROBE' /tmp/clara-acl2.txt; then ok "backend dapat publish (ACL tidak terlalu ketat)"; else bad "backend gagal publish"; fi
rm -f /tmp/clara-acl2.txt

hdr "7. ACL: backend TIDAK boleh memalsukan status esp2"
( subscribe_once 'clara/esp2/status' 4 >/tmp/clara-acl3.txt 2>&1 & )
sleep 1.5
M mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_BACKEND_USER" -P "$MQTT_BACKEND_PASS" \
  -t clara/esp2/status -q 1 -m '{"fake":"LEAK"}' >/dev/null
sleep 3
if grep -q 'LEAK' /tmp/clara-acl3.txt; then bad "BOCOR: backend bisa memalsukan status esp2"; else ok "backend ditolak menulis status esp2"; fi
rm -f /tmp/clara-acl3.txt

hdr "8. Listener WebSocket 9001 hidup?"
if ss -ltn 2>/dev/null | grep -q '127.0.0.1:9001'; then
  ok "port 9001 listening (uji WS nyata: node test/ws-probe.mjs)"
else
  bad "port 9001 tidak listening"
fi

echo
echo "══════════════════════════════════"
echo "  lulus: $PASS   gagal: $FAIL"
echo "══════════════════════════════════"
[ "$FAIL" -eq 0 ]
