// ── Collector MQTT: telemetri stasiun sensor (ESP1) ─────────────────────────
// Menerima pembacaan warna + hitungan lajur, lalu:
//   1. menyimpan deteksi ke tabel `detections` (raw + hasil klasifikasi)
//   2. menyimpan hitungan lajur ke `measurements` sebagai metrik kumulatif
//   3. menandai perangkat hidup (lastSeen) untuk indikator online di web
//
// Kenapa deteksi dan hitungan dipisah ke tabel berbeda:
//   detections  = "objek apa yang terlihat" (satu baris per pembacaan)
//   measurements= "berapa banyak per lajur" (deret waktu kumulatif)
// Menyatukannya membuat query agregasi harus menebak-nebak baris mana yang apa.
import { validateStationReading, METRICS } from '../domain.mjs';

export const STATION_TOPICS = {
  telemetry: 'clara/esp1/telemetry',
  status: 'clara/esp1/status',
  event: 'clara/esp1/event',
};

// Batas waktu — asimetris, dan itu disengaja.
//
// Versi pertama memakai |selisih| < 10 menit. Itu SALAH: perangkat yang
// kehilangan WiFi 30 menit akan mengirim buffer offline-nya dengan timestamp
// lama, lalu semuanya ditolak — buffer jadi tidak berguna justru pada kasus
// yang ia ada untuk menangani.
//
//   MASA DEPAN  > 10 menit  → jam perangkat salah. Ditolak: data "dari masa
//                             depan" akan merusak grafik dan urutan.
//   MASA LALU   > 7 hari    → terlalu tua, kemungkinan sampah. Ditolak.
//   Di antaranya            → diterima. Nilai yang telat adalah data yang
//                             jujur; lebih baik tercatat terlambat daripada hilang.
const FUTURE_TOLERANCE_MS = 10 * 60 * 1000;
const PAST_TOLERANCE_MS = 7 * 24 * 60 * 60 * 1000;

export function createStationCollector({ pool, mqtt, now = () => new Date() }) {
  // Kapan ESP1 terakhir melapor. Dipakai untuk memutuskan apakah perintah
  // reset layak dikirim. Sebelumnya dashboard memakai states.device.lastSeen
  // yang hanya di-update ESP2 — akibatnya ESP1 yang hidup bisa tampak offline,
  // dan sebaliknya perintah reset bisa dikirim ke alat yang sudah mati.
  let lastSeen = null;

  /** Menyimpan satu pembacaan. Dipisah supaya bisa diuji tanpa broker. */
  async function handleReading(body) {
    const { errors, data } = validateStationReading(body);
    if (errors.length) {
      console.warn('[station] payload ditolak:', errors.join('; '));
      return { ok: false, reason: 'invalid', errors };
    }

    const at = new Date(data.ts);
    // Perangkat terbukti hidup begitu payload yang sah tiba — terlepas dari
    // timestamp isinya. Payload dari buffer offline bisa berumur berjam-jam,
    // tapi kedatangannya sekarang berarti ESP1 sedang tersambung.
    lastSeen = now().toISOString();
    const delta = at.getTime() - now().getTime();
    if (delta > FUTURE_TOLERANCE_MS) {
      console.warn(`[station] timestamp ${Math.round(delta / 1000)}s di masa depan — jam perangkat salah`);
      return { ok: false, reason: 'clock-future', skewMs: delta };
    }
    if (-delta > PAST_TOLERANCE_MS) {
      console.warn(`[station] timestamp ${Math.round(-delta / 3600000)} jam ke belakang — terlalu tua`);
      return { ok: false, reason: 'clock-past', skewMs: delta };
    }
    // Data yang telat (buffer offline) tetap dicatat, tapi diberi tanda di log
    // supaya saat menelusuri "kenapa grafik bolong" penyebabnya jelas.
    if (-delta > FUTURE_TOLERANCE_MS) {
      console.log(`[station] data telat ${Math.round(-delta / 60000)} menit (buffer offline) — tetap disimpan`);
    }

    try {
      // Esp1 sekarang hanya mengirim hitungan lajur (TCS34725 pindah ke ESP2).
      // Baris detections hanya ditulis kalau payload benar-benar membawa warna.
      // Tanpa penjagaan ini, setiap kiriman lajur akan menulis deteksi dengan
      // red/green/blue null dan mencemari halaman warna.
      let inserted = { rowCount: 0 };
      if (data.colorRaw) {
        // ON CONFLICT: perangkat mengirim ulang saat ACK hilang. Tanpa ini,
        // satu objek bisa tercatat berkali-kali dan hitungan laporan membengkak.
        inserted = await pool.query(
          `INSERT INTO detections (device_id, ts, red, green, blue, color_raw, color_bin, exposure)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (device_id, ts) DO NOTHING
           RETURNING id`,
          [data.deviceId, at, data.red, data.green, data.blue, data.colorRaw, data.colorBin, data.exposure],
        );
      }

      if (data.counts) {
        // Kumulatif: kirim apa adanya. Server tidak menghitung selisih karena
        // perangkat yang restart akan memulai dari 0 dan selisihnya jadi negatif.
        const rows = [
          ['count_r', data.counts.r],
          ['count_g', data.counts.g],
          ['count_b', data.counts.b],
        ];
        for (const [key, value] of rows) {
          await pool.query(
            `INSERT INTO measurements (device_id, sensor_id, value, unit, timestamp, source)
             VALUES ($1,$2,$3,$4,$5,'device') ON CONFLICT DO NOTHING`,
            [data.deviceId, key, value, METRICS[key].unit, at],
          );
        }
      }

      if (inserted.rowCount) {
        console.log(`[station] ${data.deviceId} ${data.colorRaw}→${data.colorBin} ` +
          `rgb(${data.red},${data.green},${data.blue})`);
      }
      return { ok: true, stored: inserted.rowCount > 0, colorBin: data.colorBin };
    } catch (err) {
      console.error('[station] gagal menyimpan:', err.message);
      return { ok: false, reason: 'db', error: err.message };
    }
  }

  // Balasan dari ESP1 setelah perintah reset dijalankan. Ini satu-satunya
  // bukti bahwa perintah benar-benar sampai ke alat — bukan sekadar terkirim
  // ke broker. Dicatat ke tabel events supaya ada jejak kapan dan lajur mana.
  async function handleEvent(body) {
    const nama = body?.event;

    // Perangkat menolak reset karena lane tidak dikenali. Tanpa cabang ini,
    // penolakan itu tidak terlihat di mana pun dan orang akan mengira tombolnya
    // rusak — padahal perangkat sengaja menolak demi keamanan data.
    if (nama === 'lane_reset_ditolak') {
      await pool.query(
        `INSERT INTO events (timestamp, source, level, title, detail)
         VALUES ($1,'device','warning',$2,$3)`,
        [new Date(), 'Reset lajur ditolak perangkat',
         'Lane tidak dikenali oleh firmware. Tidak ada hitungan yang dihapus. Kemungkinan firmware lama atau versi web lebih baru.'],
      ).catch(err => console.error('[station] gagal menulis event tolak:', err.message));
      console.warn('[station] perangkat MENOLAK reset — lane tidak dikenali');
      return { ok: true, rejected: true };
    }

    if (nama !== 'lane_reset') {
      // Saklar RFID dinyalakan/dimatikan dari perintah. Dicatat supaya saat
      // menelusuri "kenapa kartu tidak terbaca" jelas apakah fiturnya memang
      // sedang mati atau modulnya gagal.
      if (nama === 'rfid') {
        const on = body.on === true;
        await pool.query(
          `INSERT INTO events (timestamp, source, level, title, detail)
           VALUES ($1,'device','info',$2,$3)`,
          [new Date(), on ? 'RFID dinyalakan' : 'RFID dimatikan',
           on ? 'Modul RC522 terdeteksi dan task pembaca aktif.' : 'Task pembaca berhenti; kartu tidak akan terbaca.'],
        ).catch(err => console.error('[station] gagal menulis event rfid:', err.message));
        return { ok: true, rfid: on };
      }
      return { ok: true, ignored: true };
    }
    const lane = String(body.lane ?? '?');
    if (!['r', 'g', 'b', 'all'].includes(lane)) return { ok: false, reason: 'lane' };
    await pool.query(
      `INSERT INTO events (timestamp, source, level, title, detail)
       VALUES ($1,'device','info',$2,$3)`,
      [new Date(), 'Hitungan lajur direset di perangkat',
       lane === 'all' ? 'Ketiga lajur (R/G/B) dikembalikan ke 0.' : `Lajur ${lane.toUpperCase()} dikembalikan ke 0.`],
    ).catch(err => console.error('[station] gagal menulis event reset:', err.message));
    console.log(`[station] konfirmasi reset lajur: ${lane}`);
    return { ok: true, laneReset: lane };
  }

  async function onMessage(topic, body) {
    if (topic === STATION_TOPICS.telemetry) return handleReading(body);
    if (topic === STATION_TOPICS.event) return handleEvent(body);
    return null;
  }

  return { onMessage, handleReading, handleEvent, topics: [STATION_TOPICS.telemetry, STATION_TOPICS.event], lastSeen: () => lastSeen };
}
