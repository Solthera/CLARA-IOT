#!/usr/bin/env bash
# ── Uji ACL RFID CLARA ──────────────────────────────────────────────────────
# Membuktikan dua hal sekaligus:
#   1. Yang HARUS ditolak benar-benar ditolak
#   2. Yang HARUS diizinkan benar-benar diizinkan (kontrol positif)
#
# Tanpa kontrol positif, uji "ditolak" tidak bermakna: ACL yang menolak
# segalanya juga akan lulus.
#
# Pemakaian: bash test/rfid-acl.sh
set -uo pipefail
cd "$(dirname "$0")/.."
set -a && . .secrets.txt && set +a

IMAGE=eclipse-mosquitto:2
H="-h 127.0.0.1 -p 1883"

pub() { # user pass topic payload
  docker run --rm --network host $IMAGE \
    sh -c "mosquitto_pub $H -u '$1' -P '$2' -t '$3' -q 1 -m '$4' 2>&1"
}

# subscribe di latar, publish, lalu lihat hasilnya. Tidak memakai '&' langsung;
# dipakai `timeout` + file supaya aman dijalankan dari skrip.
sub_then_pub() { # subuser subpass topic  pubuser pubpass topic payload
  local su="$1" sp="$2" st="$3" pu="$4" pp="$5" pt="$6" pl="$7"
  local out=/tmp/acl_out.$$
  rm -f "$out"
  timeout 10 docker run --rm --network host $IMAGE \
    sh -c "mosquitto_sub $H -u '$su' -P '$sp' -t '$st' -C 1 -W 5" > "$out" 2>&1 &
  local subpid=$!
  sleep 1.5
  pub "$pu" "$pp" "$pt" "$pl" >/dev/null 2>&1
  wait $subpid 2>/dev/null
  cat "$out" 2>/dev/null
  rm -f "$out"
}

lulus=0; gagal=0

# Penolakan koneksi muncul sebagai pesan error, bukan sebagai output kosong.
# Tanpa daftar ini, "not authorised" salah dibaca sebagai "lolos".
ditolak_karena_error() {
  echo "$1" | grep -qiE 'not authorised|not authorized|connection refused|connection error|timed out|bad username|invalid|error:'
}

cek() { # harapan(terima|tolak) deskripsi hasil
  local harap="$1" ket="$2" hasil="$3"
  if [ "$harap" = "terima" ]; then
    if [ -n "$hasil" ] && ! ditolak_karena_error "$hasil"; then
      printf "  [OK]  %-44s diterima\n" "$ket"; lulus=$((lulus+1))
    else
      printf "  [XX]  %-44s HARUS diterima, tapi kosong/ditolak: %s\n" "$ket" "$(echo "$hasil" | tr '\n' ' ')"; gagal=$((gagal+1))
    fi
  else
    if [ -z "$hasil" ] || ditolak_karena_error "$hasil"; then
      printf "  [OK]  %-44s ditolak\n" "$ket"; lulus=$((lulus+1))
    else
      printf "  [XX]  %-44s HARUS ditolak, tapi lolos: %s\n" "$ket" "$(echo "$hasil" | tr '\n' ' ')"; gagal=$((gagal+1))
    fi
  fi
}

echo "═══ KONTROL POSITIF (harus DITERIMA) ═══"
r=$(sub_then_pub "$MQTT_BACKEND_USER" "$MQTT_BACKEND_PASS" clara/esp1/rfid \
                 "$MQTT_ESP1_USER" "$MQTT_ESP1_PASS" clara/esp1/rfid '{"rid":900,"uid":"DEADBEEF"}')
cek terima "esp1 tulis clara/esp1/rfid" "$r"

r=$(sub_then_pub "$MQTT_ESP1_USER" "$MQTT_ESP1_PASS" clara/esp1/rfid/result \
                 "$MQTT_BACKEND_USER" "$MQTT_BACKEND_PASS" clara/esp1/rfid/result '{"rid":900}')
cek terima "backend tulis clara/esp1/rfid/result" "$r"

echo
echo "═══ HARUS DITOLAK ═══"
r=$(sub_then_pub "$MQTT_BACKEND_USER" "$MQTT_BACKEND_PASS" clara/esp2/cmd \
                 "$MQTT_ESP1_USER" "$MQTT_ESP1_PASS" clara/esp2/cmd '{"type":"stop"}')
cek tolak "esp1 tulis clara/esp2/cmd" "$r"

r=$(sub_then_pub "$MQTT_ESP1_USER" "$MQTT_ESP1_PASS" clara/esp2/status \
                 "$MQTT_BACKEND_USER" "$MQTT_BACKEND_PASS" clara/esp2/status '{"x":1}')
cek tolak "esp1 baca clara/esp2/status" "$r"

r=$(sub_then_pub "$MQTT_BACKEND_USER" "$MQTT_BACKEND_PASS" clara/esp1/rfid \
                 "$MQTT_BACKEND_USER" "$MQTT_BACKEND_PASS" clara/esp1/rfid '{"rid":901,"uid":"AAAA"}')
cek tolak "backend tulis clara/esp1/rfid (pemalsuan)" "$r"

out=$(pub "" "" clara/esp1/rfid '{"rid":902}' 2>&1)
cek tolak "anonim tulis clara/esp1/rfid" "$out"

out=$(docker run --rm --network host $IMAGE \
  sh -c "mosquitto_pub $H -u '$MQTT_ESP1_USER' -P 'salah' -t clara/esp1/rfid -m x 2>&1")
cek tolak "esp1 dengan password salah" "$out"

echo
echo "═══ RINGKASAN: $lulus lulus, $gagal gagal ═══"
[ "$gagal" -eq 0 ] || exit 1
