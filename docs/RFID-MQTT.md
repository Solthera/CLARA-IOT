# RFID lewat MQTT — cara kerja dan cara menguji

Dokumen ini menjelaskan jalur RFID CLARA: kenapa memakai MQTT (bukan HTTP),
bagaimana pesannya mengalir, dan bagaimana mengujinya **tanpa hardware**.

---

## 1. Keputusan: MQTT, bukan HTTP

Awalnya HTTP terlihat lebih alami karena RFID itu request-response. Setelah
diukur, MQTT lebih baik untuk perangkat ini:

| | HTTP untuk RFID | MQTT untuk RFID |
|---|---|---|
| Koneksi TLS hidup | 2 (MQTT + HTTP) | **1** |
| RAM saat tap (buffer 2 KB) | ~62 KB | **~31 KB** |
| Latensi verdict | ~1.684 ms (handshake baru) | **~184 ms** (terukur) |
| Deteksi offline | coba konek dulu (1–2 s terbuang) | `client.connected()` lokal, 0 ms |
| Library tambahan | `WiFiClientSecure` + `HTTPClient` | sudah ada untuk telemetri |

Semantik request-response tetap didapat lewat **reply topic + correlation id**
(`rid`), pola standar MQTT.

**Angka latensi 184 ms** berasal dari uji `bidir.mjs` (WSS dari jaringan luar ke
broker lokal). Angka RAM adalah **estimasi berdasarkan ukuran buffer mbedtls**,
belum diukur di board ESP1 — lihat §6.

---

## 2. Alur pesan

```text
   ESP1                          broker (mosquitto)              backend
    │                                   │                          │
    │  publish clara/esp1/rfid          │                          │
    │  {"rid":42,"uid":"AA:BB:CC:DD"}   │                          │
    ├──────────────────────────────────►│                          │
    │        QoS 1                      ├─────────────────────────►│
    │                                   │   ACL: hanya `esp1`      │
    │                                   │   boleh menulis topik ini│
    │                                   │                          │ cari di
    │                                   │                          │ rfid_cards
    │                                   │                          │ catat di
    │                                   │                          │ rfid_taps
    │  clara/esp1/rfid/result           │                          │
    │  {"rid":42,"ok":true,             │                          │
    │   "label":"Farel","role":"admin"} │                          │
    │◄──────────────────────────────────┤◄─────────────────────────┤
    │        QoS 1                      │   ACL: hanya `backend`   │
    │                                   │   boleh menulis balasan  │
```

### Topik

| Topik | Penulis | Pembaca | Isi |
|---|---|---|---|
| `clara/esp1/rfid` | esp1 | backend | `{rid, uid, ts?, device_id?}` |
| `clara/esp1/rfid/result` | backend | esp1 | `{rid, ok, result, label, role}` |

`result` bernilai salah satu dari:

| result | arti | tindakan perangkat |
|---|---|---|
| `granted` | kartu terdaftar dan aktif | LED hijau, tampilkan label |
| `inactive` | kartu terdaftar tapi dinonaktifkan | LED merah, "kartu nonaktif" |
| `unknown` | kartu tidak ada di database | LED merah, "tidak dikenal" |
| `denied` | dicadangkan untuk aturan tambahan | LED merah |
| (tanpa balasan 5 s) | server/broker tidak terjangkau | LED kuning, "server offline" |

**Penting:** `inactive` dan `unknown` sengaja dibedakan. Kalau kartu pernah
terdaftar lalu dicabut, pesan "kartu nonaktif" lebih informatif daripada
"tidak dikenal" — dan di log pun bisa dibedakan.

---

## 3. Kenapa `rid`, bukan UID saja

`rid` adalah nomor urut yang naik di perangkat. Fungsinya:

1. **Korelasi** — perangkat tahu balasan mana yang milik tap mana.
2. **Idempotensi** — kalau balasan hilang, perangkat mengirim ulang `rid` yang
   sama. Backend menolak duplikat lewat unique index `(device_id, rid)`, jadi
   satu tap tidak pernah tercatat dua kali.

Bukti: pada uji, rid 2 dikirim dua kali dan tabel `rfid_taps` tetap berisi
**1 baris**.

```
rid 1 = 1 baris
rid 2 = 1 baris   <- dikirim 2x
rid 3 = 1 baris
```

---

## 4. Skema database

```sql
rfid_cards (                        -- daftar putih
  uid         TEXT PRIMARY KEY,     -- 'AABBCCDD' (hex besar, tanpa pemisah)
  label       TEXT,                 -- 'Farel'
  role        TEXT,                 -- admin | operator | viewer
  active      BOOLEAN DEFAULT true, -- false = kartu dicabut
  created_by  BIGINT REFERENCES users(id),
  created_at  TIMESTAMPTZ,
  last_seen   TIMESTAMPTZ           -- diperbarui saat granted
)

rfid_taps (                         -- log setiap tap, termasuk yang ditolak
  id       BIGSERIAL PRIMARY KEY,
  ts       TIMESTAMPTZ,
  uid      TEXT,
  device_id TEXT,
  result   TEXT,                    -- granted | denied | unknown | inactive
  label    TEXT,
  rid      BIGINT,                  -- untuk dedupe
  source   TEXT                     -- device | manual
)
UNIQUE INDEX ON (device_id, rid) WHERE rid IS NOT NULL
```

UID **dinormalkan** sebelum disimpan: `"aa:bb:cc:dd"`, `"AA-BB-CC-DD"`, dan
`"aabbccdd"` semuanya menjadi `AABBCCDD`. Tanpa ini, kartu yang sama bisa
terdaftar berkali-kali dan pencabutan akses tidak berfungsi.

---

## 5. API untuk mengelola kartu

Semua endpoint butuh login. Yang mengubah data butuh role `admin`.

| Method | Endpoint | Keterangan |
|---|---|---|
| GET | `/api/rfid/cards` | daftar kartu + jumlah tap + `last_seen` |
| POST | `/api/rfid/cards` | daftarkan kartu `{uid, label, role}` (upsert) |
| PATCH | `/api/rfid/cards/:uid` | ubah `{active?, label?, role?}` |
| DELETE | `/api/rfid/cards/:uid` | hapus kartu |
| GET | `/api/rfid/taps?limit=N` | log tap terbaru (default 50, maks 200) |
| GET | `/api/rfid/taps?since=<id>` | hanya tap dengan `id` lebih besar (untuk mode enroll) |

### Mode enroll (isi UID otomatis)

Di halaman **System settings → RFID cards** ada tombol **Listen** di samping field
UID. Cara kerjanya:

1. Klik **Listen** → UI mencatat `id` tap terakhir yang sudah ada, lalu memantau
   `/api/rfid/taps?since=<id>` setiap 1,5 detik selama maksimal 30 detik.
2. Tempel kartu di reader → UID terisi otomatis, kursor pindah ke field nama.
3. Tombol berubah jadi **Stop** selama mendengarkan.

Perilaku yang disengaja:

- **Titik mulai diambil dari tap terakhir yang sudah ada.** Tanpa itu, tap lama
  akan langsung mengisi field dan admin mengira kartu baru terbaca.
- **Kartu yang sudah terdaftar diberi peringatan**, bukan diblokir — supaya admin
  tahu dia akan menimpa data yang ada (POST bersifat upsert).
- **Timeout 30 detik** dengan pesan yang jelas, bukan menunggu selamanya.
- **UID yang sudah terisi tidak dikosongkan** saat Listen gagal, supaya isian
  manual tidak hilang.

Kenapa polling, bukan WebSocket/SSE: alurnya hanya berjalan beberapa detik sekali
pakai, dan endpoint tap sudah ada. SSE akan menambah koneksi yang harus dijaga
hidup melewati cloudflared, untuk keuntungan yang tidak terasa pada satu tap.

Catatan teknis: query `since` memakai `ORDER BY id DESC LIMIT n` lalu dibalik.
Kalau memakai `ASC LIMIT n`, saat ada lebih banyak tap baru daripada `n` yang
terambil justru tap paling lama — dan UI akan mengisi UID dari kartu yang sudah
lewat.


Contoh dengan curl (butuh cookie sesi dari login):

```bash
# 1. login, simpan cookie
curl -s -c /tmp/ck.txt -X POST http://127.0.0.1:3001/api/login \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://clara.farelfirdaus.site' \
  -d '{"username":"admin","password":"<password>"}'

# 2. daftarkan kartu
curl -s -b /tmp/ck.txt -X POST http://127.0.0.1:3001/api/rfid/cards \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://clara.farelfirdaus.site' \
  -d '{"uid":"AA:BB:CC:DD","label":"Farel","role":"admin"}'

# 3. cabut akses
curl -s -b /tmp/ck.txt -X PATCH http://127.0.0.1:3001/api/rfid/cards/AABBCCDD \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://clara.farelfirdaus.site' \
  -d '{"active":false}'
```

Header `Origin` wajib dan harus salah satu yang ada di `ALLOWED_ORIGINS`,
kalau tidak akan dijawab `403 Origin not allowed`.

---

## 6. Menguji tanpa hardware

Firmware ESP1 belum ditulis. Untungnya seluruh jalur backend bisa diuji dengan
`mosquitto_pub` yang berperan sebagai ESP1.

### Uji otomatis (disarankan)

```bash
cd ~/CLARA-IOT/deploy/mqtt
bash test/rfid-acl.sh
```

Harus keluar `7 lulus, 0 gagal`. Yang diuji:

```
KONTROL POSITIF (harus DITERIMA)
  [OK]  esp1 tulis clara/esp1/rfid
  [OK]  backend tulis clara/esp1/rfid/result

HARUS DITOLAK
  [OK]  esp1 tulis clara/esp2/cmd              <- tidak bisa menggerakkan robot
  [OK]  esp1 baca clara/esp2/status
  [OK]  backend tulis clara/esp1/rfid          <- tidak bisa memalsukan tap
  [OK]  anonim tulis clara/esp1/rfid
  [OK]  esp1 dengan password salah
```

Kontrol positif itu penting: ACL yang menolak segalanya juga akan "lulus" uji
penolakan, jadi harus ada bukti bahwa jalur yang sah benar-benar terbuka.

### Uji manual satu tap

```bash
cd ~/CLARA-IOT/deploy/mqtt
set -a && . .secrets.txt && set +a

# terminal 1: tunggu balasan
docker run --rm --network host eclipse-mosquitto:2 \
  mosquitto_sub -h 127.0.0.1 -p 1883 \
  -u "$MQTT_ESP1_USER" -P "$MQTT_ESP1_PASS" \
  -t clara/esp1/rfid/result -C 1 -W 10

# terminal 2: kirim tap
docker run --rm --network host eclipse-mosquitto:2 \
  mosquitto_pub -h 127.0.0.1 -p 1883 \
  -u "$MQTT_ESP1_USER" -P "$MQTT_ESP1_PASS" \
  -t clara/esp1/rfid -q 1 \
  -m '{"rid":1,"uid":"AA:BB:CC:DD","device_id":"CLARA-ESP1"}'
```

Balasan yang diharapkan untuk kartu terdaftar:

```json
{"rid":1,"ok":true,"result":"granted","label":"Farel","role":"admin"}
```

### Uji unit (tanpa DB, tanpa broker)

```bash
cd ~/CLARA-IOT
node --test tests/rfid.test.mjs     # 16 tes
npm test                            # 24 tes (butuh Postgres)
```

---

## 7. Pengukuran yang belum dilakukan (wajib saat firmware ada)

Angka RAM di §1 adalah **estimasi**, bukan hasil ukur. Saat firmware ESP1
dijalankan, catat:

```cpp
Serial.printf("heap=%u min_heap=%u\n", ESP.getFreeHeap(), ESP.getMinFreeHeap());
```

Yang harus dibuktikan:

- [ ] free heap saat MQTT terhubung > 100 KB
- [ ] `ESP.getMinFreeHeap()` setelah 100 tap tidak turun terus (tidak ada kebocoran)
- [ ] waktu dari `publish` sampai balasan diterima (target < 500 ms di WiFi kampus)
- [ ] perilaku saat WiFi putus: MQTT reconnect otomatis, tap terakhir tidak hilang

---

## 8. Keputusan yang masih terbuka

**Fail-open atau fail-closed?** Kalau server mati saat orang tap kartu:

- *fail-closed* — tolak, alat tidak bisa dipakai. Aman, tapi demo bisa mati
  hanya karena WiFi kampus bermasalah.
- *fail-open* — izinkan, alat tetap jalan. Keamanan bergantung pada ruangan.

Saran: untuk alat praktikum, **RFID mencatat siapa yang memakai, bukan
mengunci akses**. Sorting tetap jalan tanpa kartu; kartu hanya menghasilkan
baris di `rfid_taps` dan label operator di sesi. Dengan begitu internet mati
tidak menghentikan praktikum.

Ini belum diputuskan final — perlu konfirmasi.
