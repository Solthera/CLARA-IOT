# ── CLARA MOSQUITTO — SPIKE FASE 0 ──────────────────────────────────────────
# Tujuan: membuktikan MQTT-over-WebSocket lewat Cloudflare Tunnel tembus dari
# jaringan luar rumah (hotspot HP) sebelum menulis kode aplikasi apa pun.
#
# Kalau langkah ini gagal, arsitektur harus diubah (broker cloud / VPS / HTTP).
# Karena itu dikerjakan paling awal.

Status: **belum dieksekusi** — tunggu instruksi.

## Isi folder

```text
deploy/mqtt/
  docker-compose.yml   mosquitto, bind 127.0.0.1:1883 + 127.0.0.1:9001
  mosquitto.conf       auth wajib, 2 listener (mqtt + websockets), persistence
  acl                  esp2 / backend / tester
  setup.sh             generate password acak → passwd + .secrets.txt (0600)
  test/local-check.sh  6 pemeriksaan: anon ditolak, auth, round-trip, ACL, WS
  test/ws-test.html    klien browser (mqtt.js) — buka dari HP/laptop di luar rumah
```

File yang TIDAK boleh di-commit: `passwd`, `.secrets.txt`, `data/`.

## Langkah

### 1. Setup kredensial + jalankan broker (di farel-server)

```bash
cd ~/CLARA-IOT/deploy/mqtt
bash setup.sh
docker compose up -d
docker logs clara-mosquitto --tail 20
```

Yang benar: log memuat `Opening websockets listen socket on port 9001` dan
`Opening ipv4 listen socket on port 1883`, tanpa error.

### 2. Tes lokal (masih di server)

```bash
bash test/local-check.sh
```

Harus lulus 6/6. Ini membuktikan auth dan ACL bekerja sebelum ada yang membuka
jalur dari internet.

### 3. Buat tunnel (Cloudflare Dashboard — dilakukan pemilik akun)

1. Zero Trust → Networks → Tunnels → **Create a tunnel** → tipe **Cloudflared**.
2. Nama: `clara-mqtt`.
3. Pilih environment **Docker**, salin **token** yang muncul.
4. Tab **Public Hostname** → Add a public hostname:

   | Field | Nilai |
   |---|---|
   | Subdomain | `mqtt` |
   | Domain | `farelfirdaus.site` |
   | Type | `HTTP` |
   | URL | `localhost:9001` |

   **Penting:** Service Type = `HTTP`, bukan `TCP`, bukan `HTTPS`. Cloudflare
   melakukan TLS termination di edge; mosquitto di dalam hanya bicara HTTP/WS polos.

5. Tidak perlu mengatur header WebSocket — CF meneruskan upgrade secara otomatis.

### 4. Jalankan tunnel

Tambahkan blok ini ke `~/CLARA-IOT/deploy/mqtt/docker-compose.yml` (atau file
compose terpisah) dan isi token ke `.env` folder itu:

```yaml
  cloudflared:
    image: cloudflare/cloudflared:latest
    container_name: clara-cloudflared
    restart: unless-stopped
    network_mode: host          # supaya bisa mencapai 127.0.0.1:9001
    command: tunnel --no-autoupdate run --token ${TUNNEL_TOKEN:?isi TUNNEL_TOKEN di .env}
```

```bash
echo 'TUNNEL_TOKEN=<token-dari-dashboard>' > .env
chmod 600 .env
docker compose up -d cloudflared
docker logs clara-cloudflared --tail 20
```

Cek di dashboard: tunnel berstatus **HEALTHY**.

### 5. Tes dari LUAR rumah (bukti utama)

Dari laptop di kampus atau HP dengan data seluler (matikan WiFi):

```bash
# A. cek DNS + TLS
curl -I https://mqtt.farelfirdaus.site

# B. tes MQTT-over-WS dengan klien CLI
docker run --rm -it eclipse-mosquitto:2 \
  mosquitto_sub -h mqtt.farelfirdaus.site -p 443 --ws \
  -u tester -P '<password dari .secrets.txt>' -t 'clara/#' -v
```

Kalau `mosquitto_sub` versi lama tidak punya `--ws`, pakai browser (langkah C).

```bash
# C. atau lewat browser
#    buka deploy/mqtt/test/ws-test.html (bisa via file://), isi password, klik Connect
```

Lalu dari server rumah, kirim pesan:

```bash
cd ~/CLARA-IOT/deploy/mqtt
source .secrets.txt
docker run --rm --network host eclipse-mosquitto:2 \
  mosquitto_pub -h 127.0.0.1 -p 1883 -u tester -P "$MQTT_TEST_PASS" \
  -t clara/esp2/event -q 1 -m '{"eid":"wan-proof","seq":1,"col":"red","ok":true}'
```

**Bukti lulus:** pesan `wan-proof` muncul di terminal/browser di luar rumah dalam < 1 detik.

### 6. Kalau gagal — diagnosis

| Gejala | Penyebab | Tindakan |
|---|---|---|
| `curl` 502/1033 | cloudflared tidak jalan atau URL salah | cek `docker logs clara-cloudflared`, pastikan `localhost:9001` |
| `curl` 404 | Service Type bukan HTTP, atau path salah | set Type=HTTP, URL=`localhost:9001` |
| connect timeout | mosquitto tidak listen di 9001 | `ss -ltn \| grep 9001` di host |
| `not authorised` | username/password salah | cek `.secrets.txt`, `cut -d: -f1 passwd` |
| connect tapi langsung putus | `allow_anonymous false` + klien kirim kosong | pastikan mqtt.js mengirim username |
| WS upgrade gagal | Service Type TCP | ganti ke HTTP |

### 7. Setelah spike lulus

1. Hapus akun `tester` dari `acl` dan `passwd` (regenerate `passwd` tanpa tester).
2. Catat hasilnya di `PROGRESS.md` §0 Fase 0.
3. Baru lanjut Fase D (3 blocker) → Fase A (Postgres) → Fase B (MQTT backend).

## Yang TIDAK dibuktikan oleh spike ini

- Perilaku ESP32 sungguhan (RAM, TLS handshake, reconnect 4 jam). Itu Fase 3.
- Throughput/kuota. Spike hanya membuktikan jalur + auth.
- Ketahanan hotspot HP tidur. Itu uji Fase 6.
