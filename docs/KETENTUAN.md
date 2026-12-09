# Pemetaan ketentuan Project Akhir Pemrograman IoT

Acuan: PDF “Ketentuan Project Akhir Praktikum IoT-1”, Semester Ganjil 2026/2027, khususnya halaman 10–14. Ini pemetaan implementasi website, bukan pernyataan bahwa seluruh proyek fisik sudah memenuhi tugas.

> **Revisi 9 Des 2026.** Kondisi project berubah: server di rumah, alat di kampus, internet lewat
> hotspot HP. Kolom "Implementasi saat ini" di bawah menggambarkan **kode yang ada sekarang**
> (SQLite + HTTP polling). Targetnya ada di **[RENCANA-ARSITEKTUR.md](RENCANA-ARSITEKTUR.md)**
> dan **[RENCANA-PERBAIKAN-WEB.md](RENCANA-PERBAIKAN-WEB.md)**. Jangan menulis "sudah MQTT"
> di laporan sebelum fase itu benar-benar selesai — lihat bukti selesai per fase.

| Ketentuan | Implementasi saat ini | Verifikasi berikutnya |
|---|---|---|
| ≥3 parameter monitoring | Kehadiran (IR), RGB ×3 zona, tegangan, arus, daya, energi | Pasang sensor, kalibrasi, kirim data aktual |
| ≥1 kontrol website | Start/stop, mode, sudut servo; otorisasi admin di backend | **Mode Manual per-joint akan diganti `calibrate`** (WAN tidak layak untuk teleoperation); uji respons aktuator fisik dan ACK |
| Otomatisasi berbasis kondisi | State machine simulator dan kontrak API | Firmware sensor-triggered pada ESP1/ESP2 |
| Penanganan gangguan | Status offline, timeout perintah, validasi impor, restart simulator berhenti | Watchdog 5 s, buffer offline LittleFS, LWT, gangguan sensor, respons mekanis |
| Backend dan database | Express dan SQLite persisten | **Target PostgreSQL** (keputusan §5 rencana arsitektur) + uji end-to-end dengan ESP |
| Identitas, nilai, satuan, waktu | Schema pengukuran dan validasi server | `received_at` server otoritatif, `device_ts` relatif, NTP di firmware |
| Website memakai data sistem | Simulator → API → SQLite → dashboard; jalur API perangkat tersedia | Demo wajib menggunakan perangkat asli, bukan simulasi saja |
| Main control room | Ringkasan parameter, status, aktivitas, navigasi | Review kelompok/ASLAB |
| Sub-dashboard | Monitoring, kontrol, diagnostik, historis, data, laporan | Review kebutuhan akhir |
| Satu alamat utama | Seluruh halaman pada React Router, backend satu host saat production build | **Keputusan: satu origin lewat Express + cloudflared**; Pages hanya bila diwajibkan (`§12`) |
| Filter 1/3/7/14/30 hari | Historis, export dan laporan | Rekam data selama periode tersedia |
| Statistik | AVG/MIN/MAX/COUNT database dan waktu terakhir | Uji dataset tambahan jika parameter berubah |
| Keterangan data belum lengkap | Tidak mengisi histori palsu; waktu awal/akhir tersedia | Kelengkapan data mengikuti lama perekaman |
| Export CSV/Excel | CSV per parameter dan periode | CSV memenuhi opsi minimal pada PDF |
| Import Excel dan template | XLSX template, validasi tipe/sensor/unit/waktu, preview, transaksi | Format disepakati kelompok |
| Bedakan impor dan langsung | Kolom source, filter terpisah | Pertahankan pada integrasi berikutnya |
| Hindari duplikasi/overwrite | Unique key dan INSERT OR IGNORE | Uji tambahan untuk skenario firmware offline (`event_id` UNIQUE + `ON CONFLICT`) |
| Laporan PDF | Halaman laporan + CSS cetak; Save as PDF browser | Uji output printer/browser kelompok |
| Status eksekusi dan riwayat | Antrean, dikirim, selesai/gagal, ACK perangkat | Uji ACK nyata (`rid`), bukan pengakuan buatan |
| Dokumentasi dan video akhir | README, kontrak API, rencana arsitektur, pemetaan ketentuan | Proposal, laporan akhir, pengujian fisik, video belum dibuat |

> **Tambahan ketentuan yang belum tercantum di PDF tapi relevan untuk nilai:**
> fail-safe (e-stop fisik + watchdog) dan keamanan (origin allowlist, kredensial tidak di UI,
> TLS). Keduanya sekarang wajib karena alat bisa dikendalikan dari internet.

## Keputusan lingkup awal

- UI Indonesia, tema control room gelap dengan aksen mint/cyan.
- Peran admin dan pengamat.
- Portal `/dashboard` dengan kartu aplikasi dan profil, terinspirasi alur portal SSO Itenas. Empat workspace memiliki sidebar sendiri dan satu sesi autentikasi server, dalam satu alamat utama. Tidak ada integrasi akun Itenas atau federasi login lintas domain.
- Simulator lokal diberi label, tidak dicampur dengan data perangkat atau impor.
- Enam servo mengikuti kode CITRA terakhir: kanal 0, 2, 4, 6, 8, 10.
- **Warna yang diterima: biru, merah, kuning** (revisi 28 Nov 2026; sebelumnya merah/hijau/biru).
  Hijau, hitam, dan ambigu masuk **Unknown** → tray reject atau hold di pickup.
  Objek, posisi ambil, batas sendi, sensor gaya, dan kapasitas daya masih perlu keputusan
  serta pengujian hardware.
- Gaya cengkeraman tidak ditafsirkan sebagai massa benda. Diagnosis arus gabungan tidak ditampilkan sebagai persentase kesehatan servo.
