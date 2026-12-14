// ── Collector MQTT: telemetri ESP2 (INA daya + TCS34725 warna) ──────────────
// ESP2 berbagi bus I2C (SDA=21, SCL=22) untuk PCA9685, INA226/INA219, dan
// TCS34725. Telemetri dikirim ke `clara/esp2/telemetry`:
//   - daya (v/voltage, i/current, p/power, e/energy) → tabel `measurements`
//   - warna (r, g, b, color_raw, exposure)          → tabel `detections`
import { COLOR_CLASSES, METRICS, colorToBin } from '../domain.mjs';

export const ESP2_TELEMETRY_TOPICS = {
  telemetry: 'clara/esp2/telemetry',
};

const FUTURE_TOLERANCE_MS = 10 * 60 * 1000;
const PAST_TOLERANCE_MS = 7 * 24 * 60 * 60 * 1000;

export function validateEsp2Telemetry(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: ['payload harus object'], data: null };
  }

  const deviceId = body.device_id ?? 'CLARA-ESP2';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(deviceId))) errors.push('device_id tidak valid');

  let ts = null;
  if (typeof body.ts === 'number' && Number.isFinite(body.ts) && body.ts > 0) {
    ts = body.ts;
  } else if (typeof body.ts === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(body.ts)) {
    const parsed = Date.parse(body.ts);
    if (Number.isFinite(parsed)) ts = parsed;
  }
  if (ts === null) errors.push('ts harus epoch milidetik atau ISO 8601');

  // Daya INA (mendukung kunci pendek hemat RAM ESP maupun nama panjang)
  const powerAliases = [
    ['voltage', ['v', 'voltage']],
    ['current', ['i', 'current']],
    ['power', ['p', 'power']],
    ['energy', ['e', 'energy']],
  ];
  const power = {};
  let hasPower = false;
  for (const [metricKey, keys] of powerAliases) {
    const rawKey = keys.find(k => body[k] !== undefined);
    if (!rawKey) continue;
    hasPower = true;
    const val = body[rawKey];
    const m = METRICS[metricKey];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < m.min || val > m.max) {
      errors.push(`${metricKey} di luar rentang (${m.min}..${m.max} ${m.unit})`);
    } else {
      power[metricKey] = val;
    }
  }

  // Warna TCS34725 (opsional; kalau muncul salah satu, keempatnya wajib sah)
  const hasColor = ['r', 'g', 'b', 'color_raw'].some(k => body[k] !== undefined);
  let color = null;
  if (hasColor) {
    for (const ch of ['r', 'g', 'b']) {
      const v = body[ch];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 255) {
        errors.push(`${ch} harus bilangan bulat 0-255`);
      }
    }
    const rawClass = String(body.color_raw ?? '').toUpperCase();
    if (!COLOR_CLASSES.includes(rawClass)) errors.push('color_raw bukan kelas yang dikenal');

    let exposure = null;
    if (body.exposure !== undefined) {
      const ex = Number(body.exposure);
      if (!Number.isInteger(ex) || ex < 0 || ex > 8) errors.push('exposure harus 0-8');
      else exposure = ex;
    }

    if (!errors.length) {
      color = {
        red: body.r,
        green: body.g,
        blue: body.b,
        colorRaw: rawClass,
        colorBin: colorToBin(rawClass),
        exposure,
      };
    }
  }

  if (!hasPower && !hasColor) {
    errors.push('payload harus membawa metrik daya (v/i/p/e) atau warna (r/g/b/color_raw)');
  }

  return {
    errors,
    data: errors.length ? null : { deviceId, ts, power, hasPower, color },
  };
}

export function createEsp2TelemetryCollector({ pool, states, now = () => new Date() }) {
  async function handleTelemetry(body) {
    const { errors, data } = validateEsp2Telemetry(body);
    if (errors.length) {
      console.warn('[esp2-tel] payload ditolak:', errors.join('; '));
      return { ok: false, reason: 'invalid', errors };
    }

    const nowMs = now().getTime();
    if (states?.device) {
      states.device.lastSeen = new Date(nowMs).toISOString();
    }

    const at = new Date(data.ts);
    const delta = at.getTime() - nowMs;
    if (delta > FUTURE_TOLERANCE_MS) {
      console.warn(`[esp2-tel] timestamp ${Math.round(delta / 1000)}s di masa depan — ditolak`);
      return { ok: false, reason: 'clock-future', skewMs: delta };
    }
    if (-delta > PAST_TOLERANCE_MS) {
      console.warn(`[esp2-tel] timestamp terlalu tua — ditolak`);
      return { ok: false, reason: 'clock-past', skewMs: delta };
    }

    try {
      let storedPower = 0;
      for (const [key, value] of Object.entries(data.power)) {
        await pool.query(
          `INSERT INTO measurements (device_id, sensor_id, value, unit, timestamp, source)
           VALUES ($1,$2,$3,$4,$5,'device') ON CONFLICT DO NOTHING`,
          [data.deviceId, key, Number(value.toFixed(4)), METRICS[key].unit, at],
        );
        storedPower++;
      }

      let storedColor = false;
      if (data.color) {
        const res = await pool.query(
          `INSERT INTO detections (device_id, ts, red, green, blue, color_raw, color_bin, exposure)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (device_id, ts) DO NOTHING
           RETURNING id`,
          [
            data.deviceId,
            at,
            data.color.red,
            data.color.green,
            data.color.blue,
            data.color.colorRaw,
            data.color.colorBin,
            data.color.exposure,
          ],
        );
        storedColor = res.rowCount > 0;
      }

      return { ok: true, storedPower, storedColor };
    } catch (err) {
      console.error('[esp2-tel] gagal menyimpan:', err.message);
      return { ok: false, reason: 'db', error: err.message };
    }
  }

  async function onMessage(topic, body) {
    if (topic === ESP2_TELEMETRY_TOPICS.telemetry) return handleTelemetry(body);
    return null;
  }

  return {
    onMessage,
    handleTelemetry,
    topics: [ESP2_TELEMETRY_TOPICS.telemetry],
  };
}
