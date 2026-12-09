# deploy/mqtt — MOSQUITTO + CLOUDFLARE TUNNEL (Fase 0)

Tujuan: membuktikan **MQTT-over-WebSocket lewat Cloudflare Tunnel** tembus dari jaringan
luar rumah, sebelum menulis kode aplikasi apa pun. Kalau ini gagal, arsitektur harus diubah
(broker cloud / VPS / HTTP), jadi dikerjakan paling awal.

**Status: LULUS 9 Des 2026** — lihat §Hasil verifikasi di bawah.

---

## Isi folder

```text
deploy/mqtt/
  docker-compose.yml    mosquitto + cloudflared
  mosquitto.conf        auth wajib, listener mqtt 1883 + websockets 9001
  acl                   sumber ACL (di-commit): esp2 / backend / tester
  setup.sh              password acak → passwd + acl.runtime + .secrets.txt (0600)
  remove-tester.sh      hapus akun tester setelah spike (JALANKAN INI)
  test/local-check.sh   7 pemeriksaan lokal (anon, auth, round-trip, ACL, WS)
  test/ws-probe.mjs     probe WS satu klien (paling berguna dari luar rumah)
  test/bidir.mjs        dua arah: klien luar → subscriber lokal + latensi
  test/ws-test.html     klien browser (mqtt.js), buka dari HP
```

Tidak di-commit (lihat `.gitignore`): `passwd`, `acl.runtime`, `.secrets.txt`, `.env`, `data/`.

---

## Arsitektur yang dibuktikan

```text
klien luar (HP/laptop)                    farel-server (rumah)
  mqtt.js / ESP2
        │ wss://mqtt.farelfirdaus.site:443
        ▼
   Cloudflare edge  ──tunnel QUIC──►  cloudflared (network_mode: host)
                                            │ http://localhost:9001
                                            ▼
                                      mosquitto  listener 9001 (websockets)
                                            │
                                      listener 1883 (mqtt) ◄── backend nanti
```

Kunci: mosquitto **hanya bind 127.0.0.1**. Satu-satunya jalan masuk adalah tunnel.

---

## Setup (urut)

### 1. Kredensial + broker

```bash
cd ~/CLARA-IOT/deploy/mqtt
bash setup.sh                 # buat passwd, acl.runtime, .secrets.txt
docker compose up -d mosquitto
bash test/local-check.sh      # harus 7/7
```

### 2. Tunnel (dashboard Cloudflare)

Zero Trust → Networks → Tunnels → Create a tunnel → **Cloudflared** → nama `clara-mqtt`
→ environment Docker → salin token.

Public Hostname:

| Field | Nilai |
|---|---|
| Subdomain | `mqtt` |
| Domain | `farelfirdaus.site` |
| Type | **HTTP** (bukan TCP, bukan HTTPS) |
| URL | `localhost:9001` |

### 3. Jalankan connector

```bash
echo 'TUNNEL_TOKEN=<token>' > .env
chmod 600 .env
docker compose up -d
docker logs clara-cloudflared --tail 20
```

Yang benar: `Registered tunnel connection` muncul 4× (connIndex 0–3), plus
`Updated to new configuration ... hostname mqtt.farelfirdaus.site`.

### 4. Verifikasi dari luar rumah

```bash
cd deploy/mqtt/test && npm install
node ws-probe.mjs wss://mqtt.farelfirdaus.site tester '<pass dari ../.secrets.txt>'
```

Harus: `transport: websocket` → `ROUND-TRIP OK`.

### 5. Setelah lulus

```bash
bash remove-tester.sh     # hapus akun tester (punya akses readwrite clara/#)
```

---

## Hasil verifikasi — 9 Des 2026

| Uji | Hasil |
|---|---|
| `local-check.sh` — 8 pemeriksaan, **pakai akun produksi** (tanpa akun tester) | **8/8 lulus** |
| WS handshake langsung ke origin (`http://127.0.0.1:9001`) | **10/10 → 101** |
| WS handshake lewat domain | **10/10 → 101** (setelah perbaikan connector duplikat) |
| `ws-probe.mjs` lewat `wss://mqtt.farelfirdaus.site` | **6/6 round-trip OK** |
| Dua arah: publish dari wss → subscriber `127.0.0.1:1883` | **OK, latensi 184 ms** |
| Browser sungguhan (mqtt.js di halaman) lewat wss | **ROUND-TRIP OK** |

---

## Empat masalah nyata yang ditemukan saat eksekusi

Ditulis karena semuanya akan terulang kalau tidak dicatat.

### 1. Connector duplikat → 502 intermiten (paling menjebak)

Gejala: WS handshake lewat domain berhasil kadang-kadang (1 dari 5, lalu 1 dari 10),
sisanya **502**. Origin lokal selalu 101. Log cloudflared hanya mencatat request yang
berhasil, jadi terlihat seperti "origin kadang mati".

Penyebab: **dua proses cloudflared memakai token tunnel yang sama** — satu container
`competent_germain` (dibuat manual saat mengambil token di dashboard) plus `clara-cloudflared`
dari compose. Cloudflare membagi request ke kedua connector; request yang jatuh ke connector
yang tidak punya ingress aktif menghasilkan 502 di edge.

Deteksi:

```bash
docker ps --format '{{.Names}}' | xargs -I{} sh -c \
  'docker inspect {} --format "{{.Name}} {{join .Config.Cmd \" \"}}" | grep -q "--token" && echo {}'
pgrep -af 'cloudflared.*run --token'
```

**Aturan: satu tunnel = satu connector.** Kalau mau jalankan manual untuk debug, matikan
yang dari compose dulu.

### 2. `Sec-WebSocket-Protocol: mqtt` wajib

Mosquitto menutup koneksi **tanpa HTTP response** (`Empty reply from server`) kalau header
subprotocol tidak dikirim. `mqtt.js` mengirimnya otomatis; `curl` manual tidak.

Ini penting saat mendiagnosis: `curl` tanpa header akan selalu gagal dan membuat origin
terlihat rusak padahal sehat.

```bash
curl -s -o /dev/null -w '%{http_code}\n' --http1.1 \
  -H 'Sec-WebSocket-Protocol: mqtt' \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  https://mqtt.farelfirdaus.site/
```

### 3. mosquitto 2.1.4 menolak `passwd`/`acl` world-readable

`Warning: File ... has world readable permissions. Future versions will refuse to load this file.`
Bukan kosmetik. Karena mosquitto di container jalan sebagai uid **1883**, `setup.sh` melakukan
`chown 1883:1883` + `chmod 600`. File `acl` sumber tetap milik host user (supaya bisa di-commit);
yang dipakai container adalah salinan `acl.runtime`.

### 4. ACL yang menolak publish TIDAK memberi error ke publisher

Pada MQTT 3.1.1, pesan yang ditolak ACL **dibuang diam-diam**. `mosquitto_pub` keluar dengan
exit code 0. Satu-satunya cara memverifikasi adalah menaruh subscriber sah di topik itu dan
memastikan **tidak menerima apa pun**. Itu yang dilakukan `local-check.sh` §5, ditambah §5b
(kontrol positif) supaya tes tidak lulus hanya karena ACL terlalu ketat.


### 5. Celah ACL yang ketahuan dari tes sendiri

`local-check.sh` §6 menemukan `backend` punya `write clara/backend/health` tetapi **tidak**
`read` pada topik itu, sehingga backend tidak bisa berlangganan health-nya sendiri. Sudah
ditambahkan `topic read clara/backend/health` di `acl`. Tanpa tes kontrol positif, celah ini
tidak akan pernah terlihat — tes negatif saja selalu "lulus".

Aturan yang dipegang sekarang:

| User | Boleh tulis | Boleh baca |
|---|---|---|
| `esp2` | `clara/esp2/{status,telemetry,event,station,ack}` | `clara/esp2/cmd` |
| `backend` | `clara/esp2/cmd`, `clara/backend/health` | semua `clara/esp2/*`, `clara/backend/health` |

Backend **tidak** boleh menulis status/telemetri esp2 — data itu hanya boleh datang dari perangkat.

---

## Diagnosis cepat

| Gejala | Penyebab | Tindakan |
|---|---|---|
| 502 **kadang-kadang** | connector duplikat | §masalah 1 — sisakan satu |
| 502 selalu | cloudflared mati, URL salah, atau Type bukan HTTP | `docker logs clara-cloudflared`, cek ingress |
| 404 | Service Type TCP/HTTPS, atau path salah | set Type=HTTP, URL=`localhost:9001` |
| `Empty reply` dari origin | header `Sec-WebSocket-Protocol` tidak dikirim | §masalah 2 |
| `not authorised` | username/password salah | `source .secrets.txt`, cocokkan |
| connect lalu langsung putus | `allow_anonymous false` + klien tanpa kredensial | pastikan username terkirim |
| timeout | mosquitto tidak listen 9001 | `ss -ltn \| grep 9001` |

---

## Yang TIDAK dibuktikan spike ini

- Perilaku ESP32 sungguhan (RAM TLS, reconnect 4 jam, buffer LittleFS) → Fase 3.
- Throughput dan kuota hotspot → uji Fase 6.
- Ketahanan hotspot HP tidur / channel berubah → uji Fase 6.
