# Fase D — Keamanan + Autentikasi (akun, role, RFID, kiosk)

Status: **rencana, belum dieksekusi.** Tidak ada kode yang diubah oleh dokumen ini.
Menunggu ACC. Bagian yang mengubah arsitektur: **§2 (MQTT untuk ESP1)** dan **§6 (kiosk)** —
dua-duanya perlu masuk `RENCANA-ARSITEKTUR.md` setelah disetujui.

Tanggal: 9 Desember 2026.

---

## 0. Keputusan yang sudah dikunci

| # | Keputusan | Nilai |
|---|---|---|
| 1 | Role | **3**: `admin`, `operator`, `viewer` (tanpa `controller` terpisah) |
| 2 | Register page | **tidak ada** — akun dibuat admin |
| 3 | Login | dua mekanisme: **password** dan **RFID** |
| 4 | RFID reader | tersambung ke **ESP1**, lewat **MQTT** (bukan HTTP) |
| 5 | Kartu admin | **tap + password** (dua faktor) |
| 6 | Kartu operator/viewer | tap → prompt password |
| 7 | Alur tap → browser | **kiosk** (terminal terikat), bukan kode pairing |
| 8 | Layar kiosk | **diberi display**, tapi tanpa sesi sampai ada tap |
| 9 | Tap saat sudah ACTIVE | **logout** (ganti orang) |
| 10 | Sesi admin | **30 menit** |
| 11 | Setelah ACTIVE | pindah ke **dashboard penuh** (bukan tampilan kiosk) |
| 12 | SQLite | **dihapus**, tanpa migrasi data |

---

## 1. Matriks izin (role → capability)

Capability diturunkan dari role **di kode**, bukan disimpan di DB. Satu label per user,
banyak izin per label.

| Capability | admin | operator | viewer |
|---|:---:|:---:|:---:|
| `device.read` (status, telemetry, event) | ✓ | ✓ | ✓ |
| `data.read` (history, reports, export) | ✓ | ✓ | ✓ |
| `kiosk.view` (layar menampilkan status) | ✓ | ✓ | ✓ |
| `robot.arm` / `robot.start` / `robot.home` / `robot.mode` | ✓ | ✓ | — |
| `robot.stop` / `robot.pause` | ✓ | ✓ | ✓ (lihat §5) |
| `calibration.write` | ✓ | ✓ | — |
| `sorting_plan.write` | ✓ | — | — |
| `import.write` | ✓ | — | — |
| `users.read` / `users.write` / `users.role` | ✓ | — | — |
| `rfid.write` (daftar/cabut kartu) | ✓ | — | — |
| `device.provision` | ✓ | — | — |
| `audit.read` | ✓ | — | — |

Aturan tambahan yang ditegakkan di backend, bukan hanya UI:

- admin **tidak bisa** menurunkan role dirinya sendiri;
- admin **tidak bisa** menonaktifkan dirinya sendiri;
- aksi yang membuat `count(admin aktif) = 0` ditolak;
- setiap perubahan role / pembuatan akun / reset password → `audit_log`.

---

## 2. Perubahan transport: ESP1 ikut bicara MQTT

Ini mengubah §3 rencana arsitektur ("ESP2 gateway tunggal"). Yang berubah **hanya untuk
autentikasi**; sensor tetap lewat ESP-NOW ke ESP2.

```text
ESP1 (station + RFID reader)
  ├─ sensor warna/IR  ──ESP-NOW──► ESP2      (control loop, tahan internet mati)
  └─ RFID reader      ──MQTT WSS──► broker   (login, memang butuh internet)
```

Alasan ESP1 tidak lewat ESP2 untuk RFID:
kalau ESP2 sedang FAULT/reboot, jalur itu mati — padahal justru saat itu admin perlu masuk
untuk memperbaiki. Dan "satu sesi TLS per chip" tetap dipegang, jadi batas RAM aman.

### Topik + ACL baru

```text
user esp1
topic write clara/esp1/auth/rfid
topic write clara/esp1/status
topic read  clara/esp1/auth/result

user backend
topic read  clara/esp1/auth/rfid
topic read  clara/esp1/status
topic write clara/esp1/auth/result
topic write clara/esp1/cmd          (opsional: reset reader, nyalakan LED)
```

Payload:

```json
// clara/esp1/auth/rfid      (ESP1 → broker)
{ "uid": "a1b2c3d4", "reader": "esp1", "ms": 123456, "nonce": "..." }

// clara/esp1/auth/result    (backend → ESP1, untuk layar/LED reader)
{ "ok": true, "state": "pending_password", "name": "Farel", "exp": 60 }
```

`nonce` + `ms` dipakai backend untuk menolak replay (UID sama, nonce sama, dalam 60 detik).

---

## 3. Skema database (Postgres)

```sql
CREATE TABLE users (
  id                    BIGSERIAL PRIMARY KEY,
  username              TEXT UNIQUE NOT NULL,
  display_name          TEXT NOT NULL DEFAULT '',
  password_hash         TEXT NOT NULL,                    -- bcrypt, null-able hanya utk kartu? TIDAK: selalu ada
  role                  TEXT NOT NULL CHECK (role IN ('admin','operator','viewer')),
  active                BOOLEAN NOT NULL DEFAULT true,
  must_change_password  BOOLEAN NOT NULL DEFAULT true,    -- password sementara dari admin
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by            BIGINT REFERENCES users(id),
  last_login_at         TIMESTAMPTZ
);

CREATE TABLE sessions (
  token_hash    TEXT PRIMARY KEY,                          -- sha256(token), token mentah hanya di cookie
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  auth_method   TEXT NOT NULL CHECK (auth_method IN ('password','rfid','rfid+password')),
  terminal_id   TEXT,                                      -- 'kiosk-1'; NULL untuk browser remote
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL,
  ip            INET,
  user_agent    TEXT,
  revoked_at    TIMESTAMPTZ
);
CREATE INDEX sessions_user ON sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE rfid_cards (
  uid_hash      TEXT PRIMARY KEY,                          -- sha256(uid)
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label         TEXT NOT NULL DEFAULT '',
  active        BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by    BIGINT REFERENCES users(id),
  last_used_at  TIMESTAMPTZ,
  revoked_at    TIMESTAMPTZ
);
CREATE INDEX rfid_cards_user ON rfid_cards (user_id);

-- "sesi tertunda" dari tap, menunggu diklaim terminal
CREATE TABLE auth_claims (
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  terminal_id  TEXT NOT NULL,
  nonce        TEXT NOT NULL,
  needs_password BOOLEAN NOT NULL,                          -- true utk operator/viewer & admin
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,                        -- now() + 60 s
  claimed_at   TIMESTAMPTZ
);
CREATE INDEX auth_claims_terminal ON auth_claims (terminal_id) WHERE claimed_at IS NULL;

CREATE TABLE audit_log (
  id            BIGSERIAL PRIMARY KEY,
  at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_user_id BIGINT REFERENCES users(id),
  actor_role    TEXT,
  action        TEXT NOT NULL,                              -- 'user.create','user.role','rfid.revoke',...
  target_type   TEXT,
  target_id     TEXT,
  detail        JSONB NOT NULL DEFAULT '{}',
  ip            INET,
  auth_method   TEXT
);

CREATE TABLE login_attempts (
  id           BIGSERIAL PRIMARY KEY,
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip           INET,
  username     TEXT,                                        -- NULL utk percobaan RFID
  method       TEXT NOT NULL,                               -- 'password' | 'rfid'
  success      BOOLEAN NOT NULL
);
CREATE INDEX login_attempts_window ON login_attempts (at DESC);

-- kiosk = perangkat, bukan user
CREATE TABLE terminals (
  id            TEXT PRIMARY KEY,                           -- 'kiosk-1'
  label         TEXT NOT NULL,
  token_hash    TEXT NOT NULL,                              -- Bearer untuk GET /api/kiosk
  active        BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ
);
```

Catatan desain:

- `password_hash` **selalu ada**, termasuk untuk admin yang login lewat kartu — karena admin
  tetap butuh password (dua faktor).
- `sessions.token_hash` — token mentah tidak pernah disimpan, sama seperti perilaku sekarang.
- `auth_claims` umur 60 detik; tap yang ketinggalan di reader tidak bisa dipakai belakangan.
- `login_attempts` menggantikan `Map` di memori (`server/index.mjs:47`). Restart server tidak
  lagi mereset penghitung percobaan.
- `terminals` memisahkan "perangkat" dari "orang" — tablet kiosk bisa dicabut tanpa menyentuh user.

---

## 4. Endpoint

### Publik (tanpa sesi)

| Method | Path | Keterangan |
|---|---|---|
| `GET` | `/api/health` | tetap |
| `POST` | `/api/auth/login` | `{username, password}` → cookie sesi |
| `POST` | `/api/auth/logout` | hapus sesi |
| `GET` | `/api/auth/me` | sesi aktif |

### Kiosk (Bearer `terminals.token_hash`)

| Method | Path | Keterangan |
|---|---|---|
| `GET` | `/api/kiosk` | **hanya** field display: state machine, timer run, ok/gagal, daya, status ESP1/ESP2, prompt tap |
| `GET` | `/api/kiosk/claim` | klaim `auth_claims` untuk terminal ini (polling 2 s) |
| `POST` | `/api/kiosk/password` | `{claim_id, password}` → sesi untuk operator/viewer atau faktor kedua admin |

Yang **tidak** pernah ada di `/api/kiosk`: daftar user, role, konfigurasi, audit, export,
riwayat lengkap.

### Admin

| Method | Path |
|---|---|
| `GET` | `/api/users` |
| `POST` | `/api/users` → password sementara, ditampilkan **sekali** |
| `PATCH` | `/api/users/:id` (nama, role, aktif) |
| `POST` | `/api/users/:id/reset-password` |
| `GET` | `/api/users/:id/cards` |
| `POST` | `/api/users/:id/cards` (dengan UID dari tap berikutnya, atau input manual) |
| `DELETE` | `/api/cards/:uid_hash` (cabut) |
| `GET` | `/api/audit` |
| `GET`/`POST` | `/api/terminals` (buat/cabut kiosk) |

---

## 5. Halaman Login dan Kiosk (UI)

`src/main.tsx` saat ini punya form login dengan blok "Akun awal pengembangan lokal"
(baris 481–489) yang mencetak `admin / ClaraAdmin2026!` dan `pengamat / ClaraView2026!`.
**Blok itu dihapus** — diganti teks tanpa kredensial.

Tiga layar:

```text
KIOSK          tidak ada sesi
  ├ banner FAULT (selalu, jika ada)
  ├ status: state machine, timer, ok/gagal, daya sesaat, ESP1/ESP2 online
  ├ prompt besar: "Tap kartu untuk kontrol"
  ├ tombol STOP / PAUSE  ── aktif (lihat aturan di bawah)
  └ tombol lain          ── terkunci

MENUNGGU PASSWORD    setelah tap operator/viewer
  ├ nama user + avatar/initial
  ├ input password
  └ batal (10 s)

ACTIVE         sesi sah
  └ langsung ke dashboard penuh (/dashboard) sesuai role
```

Aturan penting:

1. **Stop/Pause aktif tanpa sesi.** Aksi yang mengurangi energi boleh; yang menambah wajib tap.
   Alasan: memaksa tap untuk menghentikan lengan adalah desain berbahaya.
   E-stop fisik tetap wajib — ini bukan penggantinya.
2. Kartu tidak dikenal → "kartu tidak dikenal" 3 detik → kembali ke KIOSK. Jangan diam saja.
3. Tap saat ACTIVE → **logout** (keputusan #9).
4. Timeout: IDLE/PAUSED 10 menit tanpa interaksi → KIOSK. **RUNNING tidak di-logout**;
   muncul overlay "tap untuk interaksi" supaya tidak ada lengan jalan dengan layar terkunci.
5. Sesi admin 30 menit (keputusan #10), diperpanjang hanya oleh aksi admin yang nyata.
6. Setelah ACTIVE → dashboard penuh (keputusan #11); tampilan kiosk tidak lagi ditampilkan,
   kecuali sebagai banner kecil status.

---

## 6. Fase D — daftar perubahan kode

Fase D **tidak** menunggu Postgres. Bisa dikerjakan sekarang terhadap SQLite, lalu SQL-nya
ikut pindah di Fase A. Tapi karena SQLite akan dihapus dan ada 52 `db.prepare`, lebih hemat
mengerjakan **Fase A dulu** untuk tabel akun, baru Fase D di atasnya.

Pilihan urutan (§8) menentukan mana yang dikerjakan lebih dulu.

### D-1. Origin allowlist dari env — `server/index.mjs:26-30`

```js
// sekarang: literal localhost
// menjadi:
const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
if (!['GET','HEAD'].includes(req.method) && req.get('origin') && !allowed.includes(req.get('origin')))
  return res.status(403).json({ error: 'Origin not allowed' });
```

Bukti: POST dengan `Origin: https://evil.example` → 403; dengan origin resmi → lolos.

### D-2. Cookie sesi — `server/index.mjs:75`

```js
res.cookie('clara_session', token, {
  httpOnly: true,
  sameSite: 'lax',            // 'strict' memblokir navigasi dari luar
  secure: process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === '1',
  path: '/',
  maxAge: 30 * 60 * 1000      // admin 30 menit; nilai per-role dihitung saat membuat sesi
});
```

Bukti: `Set-Cookie` memuat `Secure` saat produksi; login berhasil melewati tunnel.

### D-3. Hapus kredensial dari UI login — `src/main.tsx:481-489`

Hapus seluruh blok `<details class="demo-credentials">`. Ganti dengan satu baris:
"Minta akun ke administrator." Pindahkan kredensial ke README bagian pengembangan lokal saja.

Bukti: `grep -r "ClaraAdmin2026" src/` kosong.

### D-4. Rate limit dari DB — ganti `attempts` Map (`index.mjs:47`)

`SELECT count(*) FROM login_attempts WHERE method='password' AND success=false AND at > now() - interval '10 minutes' AND (ip = $1 OR username = $2)`
Batas 15/10 menit tetap, plus batas 5/5 menit per `(ip, username)` untuk RFID.

### D-5. Sesi di DB + `auth_method`

Ganti `sessions` SQLite → Postgres dengan kolom `auth_method`, `terminal_id`, `revoked_at`.
Logout paksa semua perangkat = `UPDATE sessions SET revoked_at = now() WHERE user_id = $1`.

### D-6. Endpoint akun + RFID + kiosk (lihat §4)

### D-7. Header keamanan tambahan

`Content-Security-Policy` (default-src 'self'), `Referrer-Policy: same-origin`,
`X-Frame-Options: DENY` (kiosk dilayani dari origin yang sama, bukan iframe).

### D-8. Halaman admin: Kelola Akun

Daftar user, buat akun (password sementara tampil sekali), ubah role, aktif/nonaktif,
reset password, daftar/cabut kartu, lihat audit. Semua aksi tercatat.

---

## 7. Alur lengkap (untuk laporan)

```text
1. Admin membuat akun di /admin/users
   → server generate password sementara (12+ char, acak)
   → ditampilkan SEKALI di UI admin (admin menyalin, tidak pernah mengetik)
   → users.must_change_password = true

2. User login pertama (username + password)
   → dipaksa ganti password → must_change_password = false

3. Admin mendaftarkan kartu
   → pilih user → "Daftarkan kartu" → tap kartu di reader ESP1
   → ESP1 publish clara/esp1/auth/rfid
   → backend: uid → sha256 → simpan rfid_cards.uid_hash
   → tap berikutnya = login

4. Login harian di kiosk
   → tap
   → ESP1 → MQTT → backend
   → rfid_cards cocok? user aktif?
       tidak → publish result "kartu tidak dikenal" → layar 3 detik → KIOSK
       ya    → role='admin'?
                 ya  → prompt password (dua faktor) → sesi 30 menit, auth_method='rfid+password'
                 tidak→ prompt password → sesi 8 jam, auth_method='rfid'
   → kiosk klaim sesi → dashboard penuh
```

Catatan: untuk operator/viewer, tap **menggantikan** username tetapi tidak menggantikan
password. Itu sesuai keputusan #6 dan tetap memberi dua faktor bagi admin.

---

## 8. Urutan kerja — dua pilihan

**Pilihan 1 (disarankan): Postgres dulu, lalu Fase D.**
Fase A (Postgres + skema akun lengkap) → Fase D di atasnya.
Kelebihan: SQL ditulis sekali. Kekurangan: celah kredensial di UI login tetap terbuka
sampai Fase D selesai.

**Pilihan 2: Fase D dulu terhadap SQLite, Postgres belakangan.**
Kelebihan: kredensial hilang lebih cepat. Kekurangan: 52 `db.prepare` ditulis dua kali,
dan skema akun dibuat di SQLite yang akan dibuang.

**Gue sarankan Pilihan 2 tapi dikerjakan cepat**: D-1, D-2, D-3 saja (30 menit, tiga file,
tanpa menyentuh database). Itu menutup risiko terbesar sekarang. Setelah itu masuk Fase A
(Postgres + skema akun penuh), lalu lanjutkan D-4 sampai D-8 di atas Postgres.

Jadi konkretnya:

```text
Sekarang : D-1 origin  +  D-2 cookie  +  D-3 hapus kredensial UI     (~30 menit)
Berikutnya: Fase A Postgres + users/sessions/rfid_cards/audit_log/login_attempts/terminals
Setelah itu: D-4..D-8 (rate limit DB, endpoint akun, kiosk, halaman admin)
```

---

## 9. Risiko yang harus dicatat jujur di laporan

1. **UID kartu Mifare mudah dikloning** (~Rp10–20 ribu, alat baca publik). Karena itu admin
   dibuat tap + password. Ini mitigasi, bukan solusi sempurna.
2. **Reader RFID fisik bisa ditinggal.** Mitigasi: `auth_claims` 60 detik + nonce anti-replay
   + overlay "tap untuk interaksi" saat RUNNING.
3. **Kiosk token adalah kunci.** Kalau tablet hilang, siapa pun bisa melihat tampilan kiosk
   (bukan kontrol). Mitigasi: token bisa dicabut dari admin, dan tampilan kiosk tidak memuat
   data sensitif.
4. **Stop tanpa autentikasi** bisa dipakai orang iseng menghentikan demo. Diterima sadar,
   karena risiko sebaliknya (tidak bisa menghentikan alat) lebih besar.
5. **Belum ada 2FA untuk login password** (TOTP). Di luar lingkup; RFID + password untuk admin
   adalah dua faktor yang diminta.
