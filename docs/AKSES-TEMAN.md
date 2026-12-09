# Teman mengakses web CLARA — pilihan

Tiga cara, dengan konsekuensi berbeda. Pilih sesuai kebutuhan.

**Status: SUDAH LIVE (9 Des 2026).** `https://clara.farelfirdaus.site` aktif — login,
dashboard, kirim perintah, dan data tersimpan di Postgres semuanya terverifikasi lewat domain publik.

**Status server (terukur 9 Des 2026):**

```text
server        farel-server, Tailscale 100.105.87.67, MagicDNS farel-server.tail347a17.ts.net
LAN           192.168.100.41 (eno1), 192.168.100.23 (wlo1)
web           LISTEN 0.0.0.0:3001
tailnet       farelfrr09@ — 6 perangkat, semuanya milik satu akun
cloudflared   tunnel clara-mqtt aktif, hostname mqtt. saja
DNS publik    mqtt.farelfirdaus.site ADA; clara.farelfirdaus.site ADA (aktif)
```

---

## Pilihan 1 — Tailscale (paling aman, teman harus install)

Teman lo butuh **akun Tailscale** dan diundang ke tailnet lo (atau memakai fitur
**node sharing** Tailscale untuk berbagi hanya mesin ini).

Setelah terhubung, dia buka:

```text
http://100.105.87.67:3001
```

**Kelebihan:** tidak ada port terbuka ke internet, hanya orang yang lo undang.
**Kekurangan:** teman harus install Tailscale + lo harus mengundang. Tidak praktis untuk
dosen yang cuma mau lihat sekali.
**Catatan:** di tailnet ini semua perangkat memakai akun `farelfrr09@`, jadi menambah teman
berarti menambah anggota tailnet (bukan sekadar berbagi satu mesin). Untuk itu gunakan
**Tailscale node sharing** agar dia hanya bisa melihat `farel-server`.

---

## Pilihan 2 — Cloudflare Tunnel, domain publik (paling praktis, direkomendasikan untuk demo)

Ini yang dipakai untuk Fase 0 (subdomain `mqtt.`). Tinggal menambah satu hostname.

### Yang lo lakukan di dashboard Cloudflare

Zero Trust → Networks → Tunnels → `clara-mqtt` → tab **Public Hostname** → Add:

| Field | Nilai |
|---|---|
| Subdomain | `clara` |
| Domain | `farelfirdaus.site` |
| Type | **HTTP** (bukan TCP/HTTPS) |
| URL | `localhost:3001` |

### Yang harus ada di `.env` server

```text
HOST=0.0.0.0                                  # sudah
COOKIE_SECURE=                                # biarkan kosong (lihat catatan)
ALLOWED_ORIGINS=https://clara.farelfirdaus.site
```

`ALLOWED_ORIGINS` **wajib**. Tanpa itu, semua aksi admin (kirim perintah, ubah rencana
sortir, impor) akan **403 Origin not allowed** — halaman tetap terbuka, tapi tombol tidak
berfungsi. Ini bukan bug, itu middleware yang bekerja.

Kalau lo juga ingin LAN tetap bisa dipakai sendiri, tambahkan:

```text
ALLOWED_ORIGINS=https://clara.farelfirdaus.site,http://100.105.87.67:3001,http://192.168.100.41:3001
```

### Kenapa `COOKIE_SECURE` dikosongkan

Atribut `Secure` pada cookie sekarang ditentukan **per-request** dari `req.secure`:

```text
lewat cloudflared (X-Forwarded-Proto: https)  → Secure AKTIF
akses LAN / localhost (http)                   → Secure MATI
```

Kalau dipaksa `COOKIE_SECURE=1`, login lewat LAN mati (browser menolak menyimpan cookie
non-HTTPS yang ditandai Secure). Kalau dipaksa `0` dan lo deploy, cookie bisa terkirim lewat
HTTP. Perilaku otomatis menghindari dua-duanya.

Sudah terverifikasi:

```text
POST /api/login via http://127.0.0.1:3001           → Secure: false, HttpOnly: true, SameSite: Lax
POST /api/login + X-Forwarded-Proto: https          → Secure: true
```

### Setelah hostname aktif

```bash
cd ~/CLARA-IOT
# pastikan ALLOWED_ORIGINS sudah diisi, lalu
for p in $(ps -eo pid,args | awk '/node server\/index.mjs/ && !/awk/ {print $1}'); do kill $p; done
npm start
```

Tes dari HP **dengan data seluler** (matikan WiFi): `https://clara.farelfirdaus.site`

---

## Pilihan 3 — Tailscale Funnel (publik, tanpa domain sendiri)

```bash
tailscale funnel --bg --https=8443 http://127.0.0.1:3001
```

Hasil: `https://farel-server.tail347a17.ts.net:8443` dapat diakses siapa pun di internet.

**Kelebihan:** tidak perlu domain atau dashboard Cloudflare.
**Kekurangan:** URL jelek (sulit diucapkan saat presentasi), dan **langsung publik** — siapa pun
yang tahu URL bisa membuka halaman login. Bisa dimatikan dengan
`tailscale funnel --https=8443 off`.
**Catatan:** jangan dipakai kalau ada `tailscale serve` lain di port 443 (Syncthing sudah
memakai `https://farel-server.tail347a17.ts.net` → `127.0.0.1:8384`). Pakai port 8443 seperti
contoh di atas.

---

## Perbandingan singkat

| | Tailscale | Cloudflare Tunnel | Funnel |
|---|---|---|---|
| Teman harus install | ya | tidak | tidak |
| URL | `100.105.87.67:3001` | `clara.farelfirdaus.site` | `...ts.net:8443` |
| HTTPS | tidak (http) | ya | ya |
| Bisa diakses dosen dari mana saja | hanya jika diundang | ya | ya |
| Perlu ubah dashboard | tidak | ya | tidak |
| Cocok untuk | teman satu tim | demo/sidang | uji cepat |

**Rekomendasi:** Pilihan 2 untuk demo (URL rapi, HTTPS, teman tidak perlu install apa pun),
Pilihan 1 untuk kerja sehari-hari dengan tim.

---

## Sebelum domain publik dibuka — daftar periksa

- [ ] `ALLOWED_ORIGINS` berisi `https://clara.farelfirdaus.site`
- [ ] Password admin **bukan** default, dan `ADMIN_PASSWORD` sudah dihapus dari `.env`
      setelah akun dibuat
- [ ] Akun untuk tiap anggota tim dibuat lewat halaman admin (bukan berbagi satu akun) —
      **belum ada** di versi ini; sementara pakai `admin` + `pengamat`
- [ ] Sudah dicek: `curl -I https://clara.farelfirdaus.site` → 200
- [ ] Sudah dicek: login dari HP dengan data seluler berhasil
- [ ] Kalau perlu, pasang **Cloudflare Access** di depan `clara.` (Zero Trust gratis ≤50 user)
      supaya bot tidak sampai ke halaman login

## Yang perlu diingat soal keamanan

Domain publik berarti halaman login bisa dilihat siapa pun di internet. Yang melindungi:

- bcrypt + rate limit 15 percobaan / 10 menit per IP **dan** per username
- tidak ada kredensial default di kode
- role ditegakkan di backend (viewer → 403 walau memaksa POST)
- tidak ada halaman register

Yang belum ada: CSP header, 2FA/TOTP, dan manajemen banyak akun (D-6/D-8).
