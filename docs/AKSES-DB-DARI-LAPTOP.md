# Akses database dari laptop

Tiga cara, urut dari yang paling aman. **Jangan** memilih cara 4 (mengekspos 5432 ke LAN
atau internet) — database ini menyimpan akun dan hash password.

Kondisi server (terukur 9 Des 2026):

```text
Tailscale     aktif; server = 100.105.87.67 (farel-server), MagicDNS tail347a17.ts.net
              laptop   = 100.77.64.80 (cachyos, online)
SSH           aktif di port 22
Postgres      LISTEN 127.0.0.1:5432  ← hanya localhost, sengaja
```

---

## Cara 1 — SSH tunnel (paling aman, tanpa mengubah apa pun di server)

Dari **laptop**:

```bash
ssh -N -L 5432:127.0.0.1:5432 farel@100.105.87.67
```

Biarkan terminal itu terbuka. Sekarang laptop punya `localhost:5432` yang meneruskan ke
Postgres di server. Buka klien Postgres (DBeaver / pgAdmin / TablePlus / psql):

```text
Host     127.0.0.1
Port     5432
Database clara
User     clara_owner        ← untuk melihat & mengubah skema
Password (lihat deploy/db/.env → CLARA_OWNER_PASSWORD)
```

Kalau hanya ingin membaca data, pakai `clara_app` (tanpa hak DDL — tidak bisa salah
menghapus tabel). Pakai `clara_owner` hanya saat memang mau mengubah skema.

Lewat Tailscale, tunnel ini juga bisa tanpa membuka port SSH ke internet sama sekali:

```bash
ssh -N -L 5432:127.0.0.1:5432 farel@farel-server    # MagicDNS
```

**Kelebihan:** tidak mengubah konfigurasi server, tidak ada port baru terbuka, siapa pun yang
bisa login SSH = bisa akses DB (dan itu memang aturan yang wajar).
**Kekurangan:** terminal harus tetap terbuka selama dipakai.

---

## Cara 2 — Bind Postgres ke Tailscale (paling nyaman untuk GUI, sedikit berubah)

Ubah `deploy/db/docker-compose.yml`, bagian `ports`:

```yaml
    ports:
      - "127.0.0.1:5432:5432"          # tetap ada untuk backend di host
      - "100.105.87.67:5432:5432"      # BARU: hanya via Tailscale
```

Lalu:

```bash
cd deploy/db && docker compose up -d
```

Di laptop (yang juga terhubung Tailscale):

```text
Host     100.105.87.67
Port     5432
Database clara
User     clara_app
```

Kenapa aman: `100.105.87.67` adalah alamat Tailscale — **tidak** bisa dijangkau dari internet
umum maupun dari LAN rumah, hanya dari perangkat di tailnet lo. Berbeda dengan `0.0.0.0:5432`
yang benar-benar berbahaya.

**Kelebihan:** GUI langsung connect, tidak perlu terminal.
**Kekurangan:** `pg_hba.conf` default image Postgres mengizinkan `host all all all scram-sha-256`,
jadi password tetap wajib — pastikan password kuat (sudah, 32 karakter acak).

Kalau ingin lebih ketat lagi, batasi di `pg_hba.conf` hanya untuk subnet Tailscale
(`100.64.0.0/10`). Itu langkah tambahan, bukan keharusan.

---

## Cara 3 — Portainer (sudah terpasang, tanpa menyentuh database)

Portainer jalan di `127.0.0.1:9000` (HTTP) dan `9443` (HTTPS). Dari laptop:

```bash
ssh -N -L 9000:127.0.0.1:9000 farel@100.105.87.67
# buka http://127.0.0.1:9000 di laptop
```

Atau, kalau memakai Cara 2, bind Portainer ke Tailscale juga:

```yaml
# docker run / compose portainer
ports:
  - "100.105.87.67:9443:9443"
```

Lalu buka `https://100.105.87.67:9443`. Ini memberi konsol container + terminal ke dalam
container Postgres (setara `psql`), tanpa membuka 5432 sama sekali.

**Kelebihan:** tidak menyentuh database; berguna untuk lihat log container.
**Kekurangan:** ini akses ke **seluruh Docker daemon** — kalau Portainer dijebol, semua
container bisa dikendalikan. Karena itu hanya di Tailscale, jangan pernah di tunnel publik.

---

## Cara 4 — JANGAN

| Jangan | Alasan |
|---|---|
| `0.0.0.0:5432` di compose | Postgres terbuka ke LAN & internet; dipindai dalam hitungan jam |
| Hostname `db.` di cloudflared | Mengekspos database ke internet publik lewat tunnel |
| `GRANT ... TO PUBLIC` di ACL Postgres | Siapa pun yang bisa connect jadi bisa baca |
| Memakai `clara_admin` (superuser) dari laptop | Satu klik salah = seluruh database bisa di-drop |

---

## Rekomendasi

- **Sekali-sekali / audit data:** Cara 1 (SSH tunnel). Nol perubahan.
- **Sering pakai GUI (DBeaver dsb.):** Cara 2 (bind Tailscale). Paling praktis.
- **Mau lihat log container sambil lihat DB:** Cara 3 (Portainer via Tailscale).

Untuk project UAS, Cara 1 sudah cukup dan paling mudah dipertanggungjawabkan saat ditanya
"apakah database-nya aman?" — jawabannya: tidak ada port database yang terbuka; akses hanya
lewat SSH/tailnet.

---

## Klien yang disarankan (laptop CachyOS / Arch)

```bash
# psql saja
sudo pacman -S postgresql-libs postgresql   # atau: pacman -S postgresql

# GUI
sudo pacman -S dbeaver      # paling lengkap
# alternatif: pgadmin4 (AUR), tableplus (AUR)
```

`psql` langsung tanpa tunnel (cara 2):

```bash
PGPASSWORD='<CLARA_APP_PASSWORD>' psql -h 100.105.87.67 -U clara_app -d clara
```
