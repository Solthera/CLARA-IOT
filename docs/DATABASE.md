# CLARA — Database (PostgreSQL)

Status: **Fase A selesai 9 Des 2026.** SQLite (`node:sqlite`) sudah dihapus sepenuhnya.
Tidak ada migrasi data dari SQLite — datanya dummy.

---

## Arsitektur

```text
server/
  db/
    pool.mjs              koneksi + helper (one/query/scalar/tx/ts) + parser tipe
    migrate.mjs           runner migrasi idempoten (tabel schema_migrations)
    bootstrap.mjs         siapkan schema public pada database BARU
    migrations/
      001_init.sql        users, sessions, measurements, events, notification_reads,
                          cycles, commands, settings
      002_login_attempts.sql   rate limit login di database (bukan Map di memori)
      003_grants.sql      hak role runtime (dijalankan sebagai pemilik schema)
```

### Tiga role, sengaja dipisah

| Role | Dipakai | Boleh DDL | Boleh CREATE DATABASE |
|---|---|---|---|
| `clara_owner` | `migrate.mjs` | ya (pemilik schema) | tidak |
| `clara_app` | backend runtime | **tidak** | tidak |
| `clara_test` | `npm test` | tidak | **ya** (perlu untuk DB sementara) |
| `clara_admin` | `docker exec psql` saja | superuser | ya |

`clara_test` adalah anggota `clara_owner` dengan `NOINHERIT`: ia bisa **menyerahkan**
kepemilikan schema pada database baru, tapi **tidak mewarisi** hak DDL. Terbukti:

```text
clara_app CREATE TABLE  → ERROR: permission denied for schema public
clara_test inherit      → false
```

---

## Menjalankan

```bash
# 1. Postgres (lihat deploy/db/README.md)
cd deploy/db && bash setup.sh

# 2. Isi .env di root proyek (lihat .env.example)
DATABASE_URL=postgres://clara_app:<pass>@127.0.0.1:5432/clara
MIGRATION_DATABASE_URL=postgres://clara_owner:<pass>@127.0.0.1:5432/clara
ADMIN_PASSWORD=<password admin pertama>

# 3. Migrasi
npm run migrate
npm run migrate:status

# 4. Jalankan
npm start
```

Boot server akan mencetak `[db] akun awal "admin" dibuat dari environment` pada run pertama,
dan **tidak** membuat ulang kalau akunnya sudah ada.

---

## Konvensi tipe yang penting

1. **`pg` mengembalikan BIGINT sebagai string.** `pool.mjs` memasang parser untuk OID 20 →
   `Number`. Tanpa ini, `{"id":"1"}` membuat `Number.isInteger` gagal dan perbandingan id
   di frontend meleset. Ini bukan detail kosmetik: sudah pernah menggagalkan endpoint
   notifikasi.
2. **`NUMERIC` juga string** (OID 1700). Skema memakai `DOUBLE PRECISION` supaya nilai
   sampai ke UI sebagai angka; parser tetap dipasang untuk query agregat.
3. **`TIMESTAMPTZ`** dikembalikan sebagai `Date`. Semua parameter waktu dikirim sebagai
   objek `Date` (helper `ts()`), bukan string — menghindari pergeseran zona waktu.
4. **`timestamp` adalah nama kolom yang sah** di Postgres (bertabrakan dengan nama tipe,
   tapi Postgres menerimanya). Sudah diuji.

---

## Tes

```bash
# dengan Postgres (butuh role clara_test)
export TEST_ADMIN_URL=postgres://clara_test:<pass>@127.0.0.1:5432/clara
export MIGRATION_URL=postgres://clara_owner:<pass>@127.0.0.1:5432/clara
export APP_USER=clara_app APP_PASS=<pass>
npm test
```

Setiap run:

1. membuat `clara_test_<8 hex>` (acak)
2. `bootstrap.mjs` → schema public diserahkan ke `clara_owner`
3. `migrate.mjs` → semua migrasi diterapkan
4. server dijalankan di port 3199 terhadap database itu
5. setelah selesai: `DROP DATABASE ... WITH (FORCE)`

Database `clara` **tidak disentuh**. Kalau `TEST_ADMIN_URL` / `MIGRATION_URL` kosong,
8 tes integrasi **dilewati** dengan pesan jelas (bukan gagal) — supaya `npm test` di mesin
tanpa Postgres tetap masuk akal.

---

## Catatan migrasi berikutnya

Skema sekarang **mempertahankan bentuk data yang sudah dipakai UI**
(`measurements`, `cycles`, `events`, `commands`, `settings`). Ini keputusan sadar: Fase A
bertujuan mengganti mesin database tanpa merusak 14 halaman yang sudah jalan.

Rencana normalisasi jangka panjang (Fase berikutnya, mengubah kontrak API):

| Sekarang | Target |
|---|---|
| `measurements(device_id, sensor_id, value, unit, timestamp, source)` | `zone_readings` (RGB+IR per zona) + `power_samples` (V/I/P) |
| `cycles` | `sorting_events` + `runs` |
| kolom `source` | `run_id` + flag simulasi |

Jangan lakukan keduanya sekaligus: mengganti database dan mengganti kontrak API di satu
langkah membuat kegagalan sulit dilacak.
