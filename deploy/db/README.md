# deploy/db — POSTGRES CLARA

Postgres **khusus untuk CLARA**, terpisah dari proyek lain. Tidak dibagi dengan
aplikasi lain di server ini (keputusan 9 Des 2026).

**Status: TERPASANG & TERVERIFIKASI 9 Des 2026.**

---

## Kondisi terukur

```text
container   clara-postgres
image       postgres:17-alpine   (PostgreSQL 17.12)
port        127.0.0.1:5432   → backend di host
            100.105.87.67:5432 → DBeaver dari laptop lewat Tailscale (lihat docs/DBEAVER.md)
status      healthy
data        ./data  (bind mount, bukan named volume)
```

Tuning (`max_connections=40`, `shared_buffers=256MB`, `effective_cache_size=1GB`,
`work_mem=4MB`, `maintenance_work_mem=64MB`) dipilih untuk server 6,7 GB yang juga
menjalankan 9Router, openbot, mosquitto, dan beberapa container lain.

---

## Dua role, sengaja dipisah

| Role | Dipakai oleh | Boleh DDL? |
|---|---|---|
| `clara_owner` | migrasi / skrip skema | **ya** (pemilik schema) |
| `clara_app` | backend saat runtime | **tidak** |
| `clara_admin` | superuser, hanya lewat `docker exec psql` | ya (jangan dipakai aplikasi) |

Terbukti dengan uji langsung, bukan asumsi:

```text
clara_owner CREATE TABLE                 → sukses
clara_app   CREATE TABLE                 → ERROR: permission denied for schema public
clara_app   INSERT / SELECT tabel owner  → sukses
clara_app   DROP TABLE                   → ERROR: must be owner of table
```

Alasannya: kalau backend kena bug atau SQL injection, penyerang hanya bisa
membaca/menulis data lewat aplikasi — tidak bisa menghapus tabel atau mengubah skema.

---

## Setup

```bash
cd ~/CLARA-IOT/deploy/db
bash setup.sh          # buat .env (password acak 0600) + nyalakan + tunggu healthy
```

`.env` berisi:

```text
POSTGRES_DB=clara
POSTGRES_ADMIN_USER=clara_admin
POSTGRES_ADMIN_PASSWORD=...
CLARA_OWNER_USER=clara_owner
CLARA_OWNER_PASSWORD=...
CLARA_APP_USER=clara_app
CLARA_APP_PASSWORD=...
```

`init/01-roles.sh` **hanya berjalan sekali**, saat folder `data/` masih kosong.
Kalau nanti diubah, jalankan manual:

```bash
docker exec -i clara-postgres psql -U clara_admin -d clara < init/01-roles.sql
```

---

## DSN untuk backend

Backend berjalan di **host** (bukan container), jadi memakai localhost:

```text
DATABASE_URL=postgres://clara_app:<CLARA_APP_PASSWORD>@127.0.0.1:5432/clara
```

Kalau kelak backend dipindah ke container, host menjadi nama service (`postgres`) dan
container harus join network `db_default`.

Migrasi memakai role yang berbeda (punya DDL):

```text
MIGRATION_DATABASE_URL=postgres://clara_owner:<CLARA_OWNER_PASSWORD>@127.0.0.1:5432/clara
```

---

## Backup

```bash
bash backup.sh
```

- `pg_dump --format=custom` → `backups/clara-<stamp>.dump`
- **diverifikasi** dengan `pg_restore --list` setiap kali; skrip keluar non-zero kalau dump
  tidak bisa dibaca. Backup yang tidak pernah dites restore bukan backup.
- retensi: 7 harian + 4 mingguan (Minggu disimpan sebagai `*.weekly.dump`)

Restore:

```bash
docker exec -i clara-postgres pg_restore -U clara_owner -d clara --no-owner --no-privileges \
  < backups/clara-20261209-210429.dump
```

**Sudah diuji end-to-end**: tabel dibuat → dump → tabel di-drop → restore → data kembali
(`1|sebelum backup`).

Cron harian:

```cron
30 2 * * * cd /home/farel/CLARA-IOT/deploy/db && bash backup.sh >> backups/backup.log 2>&1
```

---

## Yang TIDAK boleh dilakukan

1. **Jangan** ubah port menjadi `0.0.0.0:5432` (bind ke Tailscale boleh, ke `0.0.0.0` tidak). Postgres yang terbuka ke internet ditemukan
   dalam hitungan jam, dan database ini menyimpan akun + hash password.
2. **Jangan** tambahkan hostname `db.` di cloudflared. Akses dari luar rumah hanya lewat
   SSH tunnel (`ssh -L 5432:127.0.0.1:5432 farel@server`).
3. **Jangan** pakai `clara_admin` di `DATABASE_URL` aplikasi.
4. **Jangan** commit `.env`, `data/`, atau `backups/`.

---

## Reset total (data hilang)

```bash
cd ~/CLARA-IOT/deploy/db
docker compose down
rm -rf data/
bash setup.sh          # .env lama dipakai ulang; init/01-roles.sh jalan lagi
```

Catatan: mengubah password di `.env` **tidak** mengubah password di dalam Postgres kalau
folder `data/` sudah ada. Password hanya di-set saat inisialisasi pertama.
