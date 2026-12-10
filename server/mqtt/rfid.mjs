// ── Collector MQTT: RFID ─────────────────────────────────────────────────────
// Menangani pola request-response lewat MQTT:
//
//   ESP1  → clara/esp1/rfid          {"rid":42,"uid":"AA:BB:CC:DD","ts":...}
//   backend → clara/esp1/rfid/result  {"rid":42,"ok":true,"label":"Farel",...}
//
// Kenapa tetap MQTT dan bukan HTTP: satu koneksi TLS saja untuk seluruh
// perangkat. HTTP memaksa koneksi TLS kedua (atau handshake baru tiap tap),
// yang di ESP32 berarti +31 KB RAM dan +1,5 detik latensi per tap.
//
// Kegagalan yang ditangani:
//   · rid dobel (perangkat kirim ulang karena balasan hilang) → idempoten
//   · uid tidak valid                                        → balas, jangan crash
//   · kartu tidak dikenal / nonaktif                          → tetap dicatat di rfid_taps
//   · DB error                                               → balas {ok:false, reason:'db'}
import { one } from '../db/pool.mjs';
import { normUid, decideTap, validateRfidPayload } from '../domain.mjs';

export const TOPICS = {
  rfidIn: 'clara/esp1/rfid',
  rfidOut: 'clara/esp1/rfid/result',
  esp1Status: 'clara/esp1/status',
  esp1Telemetry: 'clara/esp1/telemetry',
};

// Batas uid yang boleh dicatat di log tap. UID valid maksimal 32 hex, jadi
// 40 karakter cukup; ini mencegah payload sampah mengisi tabel.
const MAX_UID_LOG = 40;

export function createRfidCollector({ pool, mqtt, now = () => new Date() }) {
  /**
   * Proses satu tap. Dipisah dari handler MQTT supaya bisa diuji langsung
   * tanpa broker.
   */
  async function handleTap(body) {
    const errors = validateRfidPayload(body);
    const rid = Number.isInteger(body?.rid) ? body.rid : null;

    if (errors.length) {
      console.warn('[rfid] payload ditolak:', errors.join('; '));
      // Balasan tetap dikirim kalau rid ada, supaya perangkat tidak menunggu
      // 5 detik lalu menandai "server tidak terjangkau" padahal salah payload.
      if (rid !== null) mqtt.publish(TOPICS.rfidOut, { rid, ok: false, reason: 'invalid', detail: errors.join('; ') });
      return { ok: false, reason: 'invalid', errors };
    }

    const uid = normUid(body.uid);
    const deviceId = body.device_id || 'CLARA-ESP1';

    try {
      const card = await one(
        pool,
        'SELECT uid, label, role, active FROM rfid_cards WHERE uid = $1',
        [uid],
      );
      const decision = decideTap(card);

      // INSERT ... ON CONFLICT DO NOTHING pada unique (device_id, rid) membuat
      // tap ganda tidak menghasilkan dua baris. Kalau rid sudah pernah diproses,
      // kita tetap membalas dengan keputusan yang sama — perangkat tidak peduli
      // ini pemrosesan pertama atau ulangan.
      const inserted = await one(
        pool,
        `INSERT INTO rfid_taps (uid, device_id, result, label, rid)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (device_id, rid) WHERE rid IS NOT NULL DO NOTHING
         RETURNING id, ts`,
        [uid, deviceId, decision.result, decision.label.slice(0, MAX_UID_LOG), rid],
      );

      if (inserted && decision.result === 'granted') {
        await pool.query('UPDATE rfid_cards SET last_seen = $2 WHERE uid = $1', [uid, now()]);
      }

      mqtt.publish(TOPICS.rfidOut, {
        rid,
        ok: decision.result === 'granted',
        result: decision.result,
        label: decision.label,
        role: card?.role ?? null,
      });

      console.log(`[rfid] ${deviceId} uid=${uid} → ${decision.result}` +
        (decision.label ? ` (${decision.label})` : '') + (inserted ? '' : ' [rid ulangan]'));

      return { ok: decision.result === 'granted', result: decision.result, label: decision.label, duplicate: !inserted };
    } catch (err) {
      console.error('[rfid] gagal memproses tap:', err.message);
      // Balas supaya perangkat tidak menggantung. Perangkat akan menampilkan
      // indikator "server error", bukan "tidak dikenal" — beda makna.
      mqtt.publish(TOPICS.rfidOut, { rid, ok: false, reason: 'db' });
      return { ok: false, reason: 'db', error: err.message };
    }
  }

  /** Handler yang didaftarkan ke klien MQTT. */
  async function onMessage(topic, body) {
    if (topic === TOPICS.rfidIn) return handleTap(body);
    // Topik lain (status, telemetri ESP1) ditangani modul terpisah nanti.
    return null;
  }

  return { onMessage, handleTap, topics: [TOPICS.rfidIn] };
}
