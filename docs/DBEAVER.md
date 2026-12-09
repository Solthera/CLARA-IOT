# DBeaver → database CLARA

Dua cara. **Cara A** (Tailscale langsung) paling nyaman. **Cara B** (SSH tunnel) dipakai kalau
laptop tidak terhubung Tailscale.

---

## Cara A — Tailscale langsung (sudah aktif di server)

Port 5432 sekarang listen di dua alamat:

```text
127.0.0.1:5432        backend CLARA di host
100.105.87.67:5432    DBeaver dari laptop lewat tailnet
```

### Syarat

Laptop harus **online di Tailscale**. Cek dulu:

```bash
tailscale status | grep -E "farel-server|cachyos"
# atau
tailscale ping farel-server
```

Kalau belum: `sudo tailscale up`, lalu login dengan akun yang sama.

### Langkah di DBeaver

1. **Database → New Database Connection** → pilih **PostgreSQL** → Next
2. Isi:

   | Field | Nilai |
   |---|---|
   | Host | `100.105.87.67` (atau `farel-server` kalau MagicDNS aktif) |
   | Port | `5432` |
   | Database | `clara` |
   | Username | `clara_app` |
   | Password | lihat `deploy/db/.env` → `CLARA_APP_PASSWORD` |

3. Centang **Save password** kalau mau (dikunci keyring OS).
4. Klik **Test Connection** → harus muncul `Connected` + versi `PostgreSQL 17.12`.
5. Kalau muncul dialog "Driver files download", izinkan (unduh driver JDBC sekali).

### Kalau Test Connection gagal

| Pesan error | Arti | Tindakan |
|---|---|---|
| `Connection refused` | laptop tidak di tailnet, atau port belum terbuka | `tailscale ping farel-server`, lalu `docker ps` di server |
| `timeout` | firewall / tailnet bermasalah | coba `ping 100.105.87.67` |
| `password authentication failed` | password salah atau salah role | ambil ulang dari `.env` |
| `database "clara" does not exist` | salah nama DB | pakai `clara` |
| `FATAL: no pg_hba.conf entry` | bind alamat belum ada | `cd deploy/db && docker compose up -d` |

### Kenapa `clara_app`, bukan `clara_admin`

`clara_app` **tidak punya hak DDL**. Di DBeaver artinya:

```text
boleh : SELECT, INSERT, UPDATE, DELETE, lihat data
tidak  : CREATE TABLE, ALTER TABLE, DROP TABLE
```

Itu disengaja. Di DBeaver, tombol "Drop table" akan gagal dengan
`permission denied for schema public` — bukan bug, itu perlindungan.

Kalau memang perlu mengubah skema (menambah kolom, dsb.), buat koneksi kedua dengan
`clara_owner`. Jangan jadikan `clara_owner` koneksi harian.

---

## Cara B — SSH tunnel (tanpa Tailscale)

Di laptop:

```bash
ssh -N -L 5432:127.0.0.1:5432 farel@100.105.87.67
```

Lalu di DBeaver:

| Field | Nilai |
|---|---|
| Host | `127.0.0.1` |
| Port | `5432` |
| Database | `clara` |
| Username | `clara_app` |

Terminal SSH harus tetap terbuka selama DBeaver dipakai.

---

## Password (dari `deploy/db/.env`)

```text
clara_app   → CLARA_APP_PASSWORD
clara_owner → CLARA_OWNER_PASSWORD     (hanya untuk ubah skema)
```

Jangan pakai `clara_admin` (superuser) dari laptop.

Ambil nilainya di server:

```bash
cd ~/CLARA-IOT/deploy/db
set -a; . .env; set +a
echo "app   : $CLARA_APP_PASSWORD"
echo "owner : $CLARA_OWNER_PASSWORD"
```

---

## Begitu tersambung — hal pertama yang layak dilihat

```sql
-- isi database
SELECT schemaname, relname AS tabel, n_live_tup AS baris
FROM pg_stat_user_tables ORDER BY n_live_tup DESC;

-- migrasi yang sudah diterapkan
SELECT * FROM schema_migrations ORDER BY applied_at;

-- siklus pemilahan terakhir
SELECT id, timestamp, category, duration, status, disposition
FROM cycles ORDER BY id DESC LIMIT 20;

-- pengukuran terbaru per sensor
SELECT sensor_id, value, unit, timestamp
FROM measurements WHERE source = 'simulator'
ORDER BY timestamp DESC LIMIT 20;

-- akun (hash bcrypt, jangan pernah SELECT password_hash ke screenshot)
SELECT id, username, role, display_name, created_at FROM users;

-- ukuran tiap tabel
SELECT relname, pg_size_pretty(pg_total_relation_size(oid)) AS ukuran
FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace
ORDER BY pg_total_relation_size(oid) DESC;
```

### Yang perlu diingat saat pakai DBeaver

1. **Jangan mengedit tabel di tab "Data" tanpa WHERE** — DBeaver minta konfirmasi, baca dulu.
2. **Jangan DROP apa pun** dengan `clara_owner`. Kalau perlu, backup dulu: `bash deploy/db/backup.sh`.
3. **Export ke CSV** dari DBeaver aman (read-only).
4. Kalau DBeaver menampilkan `timestamp` dengan zona waktu berbeda: kolomnya `TIMESTAMPTZ`,
   DBeaver menampilkan sesuai zona waktu laptop. Datanya UTC. Ini benar, bukan bug.
5. Kalau DBeaver tidak menampilkan hasil karena "transaction aborted": klik **Rollback**
   (ikon panah) lalu ulangi query — satu statement gagal membatalkan seluruh transaksi.

---

## Mencabut akses lagi

Hapus baris ini di `deploy/db/docker-compose.yml`, lalu `docker compose up -d`:

```yaml
      - "${TAILSCALE_IP:-100.105.87.67}:5432:5432"
```

Setelah itu database kembali hanya bisa diakses dari localhost server (butuh SSH tunnel).
