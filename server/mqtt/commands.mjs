// ── Jembatan perintah: backend ⇄ ESP2 lewat MQTT ────────────────────────────
//
// Sebelum modul ini ada, `POST /api/commands` hanya menulis baris 'pending' lalu
// berhenti. Tidak ada yang mengirimnya. Karena ada penjagaan "satu perintah
// aktif per source", klik berikutnya ditolak 409 — satu klik mematikan tombol
// sampai tabel dibersihkan manual. Modul ini menutup lubang itu.
//
// Alur:
//   web  → POST /api/commands → INSERT 'pending'
//        → dispatch()  → publish clara/esp2/cmd  {id,type,payload,ts}
//        → status 'dispatched', transport 'mqtt'
//   ESP2 → clara/esp2/ack {id,status,message}
//        → handleAck() → status 'completed' | 'failed'
//
// Kalau broker sedang mati, perintah TIDAK dibuang: transport ditandai 'http'
// dan status tetap 'pending', sehingga jalur lama GET /api/device/commands
// masih bisa memungutnya. Perangkat yang tidak bisa MQTT tetap hidup.
//
// Kenapa retain=false untuk cmd: pesan retained akan dikirim ulang ke perangkat
// yang baru tersambung. Perintah "start" yang tertinggal berjam-jam lalu
// dieksekusi saat ESP2 baru online adalah kecelakaan, bukan fitur.
// Retain hanya dipakai untuk status (lihat TOPICS.status).
import { one } from '../db/pool.mjs';
import { BOX_COLORS } from '../domain.mjs';

export const TOPICS = {
  cmd: 'clara/esp2/cmd',
  jog: 'clara/esp2/jog',
  ack: 'clara/esp2/ack',
  status: 'clara/esp2/status',
};

const MAX_MESSAGE = 500;

// Validasi status yang dilaporkan perangkat. Payload perangkat selalu dianggap
// tidak tepercaya: ia bisa mengirim kategori yang tidak ada di alat, atau enam
// sudut yang mustahil, dan itu akan tampil di dashboard sebagai fakta.
export function validateStatus(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ['status harus berupa object'];
  if (body.mode !== undefined && !['auto', 'manual', 'gamepad'].includes(body.mode))
    errors.push('mode tidak valid');
  if (body.running !== undefined && typeof body.running !== 'boolean')
    errors.push('running harus boolean');
  if (body.phase !== undefined && (typeof body.phase !== 'string' || body.phase.length > 80))
    errors.push('phase tidak valid');
  if (body.category !== undefined && ![...BOX_COLORS, null].includes(body.category))
    errors.push('category tidak valid');
  if (body.angles !== undefined
    && (!Array.isArray(body.angles) || body.angles.length !== 6
      || body.angles.some(v => v !== null && (!Number.isFinite(v) || v < 0 || v > 180))))
    errors.push('angles harus berisi enam sudut 0-180 atau null');
  if (body.links !== undefined) {
    if (!body.links || typeof body.links !== 'object' || Array.isArray(body.links)) {
      errors.push('links harus object');
    } else {
      for (const k of ['sensorStation', 'espNow', 'ps4']) {
        if (body.links[k] !== undefined && body.links[k] !== null && typeof body.links[k] !== 'boolean')
          errors.push(`links.${k} harus boolean atau null`);
      }
      if (body.links.gamepadSupported !== undefined && typeof body.links.gamepadSupported !== 'boolean')
        errors.push('links.gamepadSupported harus boolean');
    }
  }
  if (body.ts !== undefined && parseTs(body.ts) === null)
    errors.push('ts harus epoch milidetik atau ISO 8601');
  return errors;
}

/**
 * Terima epoch-ms (angka) atau ISO 8601. Mengembalikan null kalau tidak sah.
 * Tidak memakai `new Date(x)` langsung: `new Date("5")` dan `new Date(true)`
 * menghasilkan tanggal yang tampak sah padahal sampah.
 */
function parseTs(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

/** Payload kolom TEXT bisa berupa string JSON atau object. Jangan pernah melempar. */
function parsePayload(value) {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(value || '{}'); } catch { return {}; }
}

export function createCommandBridge({ pool, mqtt, states, deviceLinks = null, log = () => {}, now = () => new Date() }) {
  /**
   * Kirim satu baris `commands` ke perangkat.
   * Mengembalikan { transport, published } supaya pemanggil bisa jujur
   * melaporkan ke pengguna apakah perintah benar-benar keluar.
   */
  async function dispatch(row) {
    const body = {
      id: row.id,
      type: row.type,
      payload: parsePayload(row.payload),
      ts: now().toISOString(),
    };

    let sent = false;
    try {
      sent = mqtt.publish(TOPICS.cmd, body, { qos: 1, retain: false }) === true;
    } catch (err) {
      console.error('[cmd] publish gagal:', err.message);
      sent = false;
    }

    if (sent) {
      await pool.query(
        `UPDATE commands SET status = 'dispatched', transport = 'mqtt',
                updated_at = now(), message = 'Dikirim lewat MQTT; menunggu ACK'
          WHERE id = $1 AND status = 'pending'`, [row.id]);
      return { transport: 'mqtt', published: true };
    }

    // Broker mati. Jangan tandai gagal — jalur HTTP masih bisa memungutnya,
    // dan tick() akan menandai timeout kalau tidak ada yang mengambil.
    await pool.query(
      `UPDATE commands SET transport = 'http',
              message = 'MQTT tidak terhubung; menunggu diambil jalur HTTP'
        WHERE id = $1 AND status = 'pending'`, [row.id]);
    return { transport: 'http', published: false };
  }

  /**
   * Jalur cepat keyboard Hold-to-Move: QoS 0 tanpa tulis ke PostgreSQL.
   * Payload pendek (~24 byte) supaya hemat RAM ESP2 dan minim latensi.
   */
  function publishJog({ joint, dir }) {
    try {
      return mqtt.publish(
        TOPICS.jog,
        { j: joint, d: dir, t: now().getTime() },
        { qos: 0, retain: false },
      ) === true;
    } catch (err) {
      console.error('[jog] publish gagal:', err.message);
      return false;
    }
  }

  /** ACK dari perangkat: satu-satunya cara perintah menjadi completed/failed. */
  async function handleAck(body) {
    const id = Number(body?.id);
    if (!Number.isInteger(id) || id <= 0) return { ok: false, reason: 'id tidak valid' };

    const status = body.status === 'ok' ? 'completed' : body.status;
    if (!['completed', 'failed'].includes(status)) return { ok: false, reason: 'status tidak valid' };

    const message = typeof body.message === 'string' ? body.message.slice(0, MAX_MESSAGE) : '';

    const existing = await one(pool,
      "SELECT * FROM commands WHERE id = $1 AND source = 'device'", [id]);
    if (!existing) return { ok: false, reason: 'perintah tidak ditemukan' };
    // Perangkat mengirim ulang ACK saat balasan hilang. Itu normal, bukan error.
    if (existing.status === status) return { ok: true, duplicate: true };
    if (!['pending', 'dispatched'].includes(existing.status))
      return { ok: false, reason: `perintah sudah final (${existing.status})` };

    await pool.query(
      'UPDATE commands SET status = $1, updated_at = now(), message = $2 WHERE id = $3',
      [status, message, id]);
    log('device', status === 'completed' ? 'success' : 'warning', 'ESP32 command result',
      `${existing.type}: ${message || status}`);
    console.log(`[cmd] #${id} ${existing.type} → ${status}${message ? ` (${message})` : ''}`);
    return { ok: true };
  }

  /**
   * Status retained dari ESP2. Disimpan ke state di memori supaya
   * /api/dashboard tidak perlu menunggu perangkat mengirim ulang.
   *
   * PENTING soal `ts`: pesan status hampir selalu retained, dan broker
   * mengirimkannya ULANG setiap kali backend restart. Kalau `lastSeen` diisi
   * `new Date()` (jam server), perangkat yang sudah mati berjam-jam akan tampil
   * "online" lagi setiap restart — dashboard berbohong justru saat paling
   * dibutuhkan. Karena itu `lastSeen` memakai jam PERANGKAT (`ts`); pesan
   * basi akan terbaca sebagai perangkat offline, yang memang benar.
   *
   * Kalau `ts` tidak ada, status tetap diterima untuk pembaruan phase/mode,
   * tetapi `lastSeen` TIDAK disentuh — lebih baik perangkat tampak offline
   * daripada tampak online karena asumsi.
   */
  async function handleStatus(body) {
    const errors = validateStatus(body);
    if (errors.length) {
      console.warn('[cmd] status ditolak:', errors.join('; '));
      return { ok: false, reason: 'invalid', errors };
    }
    const s = states.device;
    for (const key of ['mode', 'running', 'phase', 'category', 'angles'])
      if (body[key] !== undefined) s[key] = body[key];

    if (body.links && deviceLinks) {
      for (const k of ['sensorStation', 'espNow', 'ps4']) {
        if (body.links[k] !== undefined) deviceLinks[k] = body.links[k];
      }
      if (body.links.gamepadSupported !== undefined)
        deviceLinks.gamepadSupported = body.links.gamepadSupported;
      deviceLinks.updatedAt = now().toISOString();
    }

    if (body.ts !== undefined) {
      const ms = parseTs(body.ts);
      // Jam perangkat yang melompat ke masa depan akan membuat perangkat
      // tampak online selamanya. Batasi ke waktu server.
      const maju = ms - now().getTime();
      s.lastSeen = new Date(maju > 60_000 ? now().getTime() : ms).toISOString();
    }
    return { ok: true, online: !!s.lastSeen };
  }

  async function onMessage(topic, body) {
    if (topic === TOPICS.ack) return handleAck(body);
    if (topic === TOPICS.status) return handleStatus(body);
    return null;
  }

  return {
    dispatch, publishJog, handleAck, handleStatus, onMessage,
    topics: [TOPICS.ack, TOPICS.status],
  };
}
