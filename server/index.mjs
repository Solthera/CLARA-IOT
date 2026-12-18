import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import bcrypt from 'bcryptjs';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, APP_URL, one, query, scalar, tx, ts } from './db/pool.mjs';
import { METRICS, PERIODS, PHASES, BOX_COLORS, ACCEPTED_COLORS, HOME_ANGLES, JOG_JOINTS, SERVO_LIMITS, validateMeasurement, validateCommand, validateJog, csvCell, normUid, prettyUid } from './domain.mjs';
import { createMqttClient } from './mqtt/client.mjs';
import { createRfidCollector, TOPICS as MQTT_TOPICS } from './mqtt/rfid.mjs';
import { createStationCollector } from './mqtt/station.mjs';
import { createCommandBridge, TOPICS as COMMAND_TOPICS } from './mqtt/commands.mjs';
import { createEsp2TelemetryCollector, ESP2_TELEMETRY_TOPICS } from './mqtt/esp2-telemetry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
mkdirSync(dataDir, { recursive: true });

const pool = createPool(APP_URL, Number(process.env.PG_POOL_MAX || 10), 'app');

const tokenPath = path.join(dataDir, 'device-token.txt');
const deviceToken = process.env.DEVICE_TOKEN
  || (existsSync(tokenPath) ? readFileSync(tokenPath, 'utf8').trim() : randomBytes(32).toString('hex'));
if (!process.env.DEVICE_TOKEN && !existsSync(tokenPath)) writeFileSync(tokenPath, deviceToken);

// ── MQTT ────────────────────────────────────────────────────────────────────
// Backend menjadi satu-satunya pihak yang menjawab tap RFID dari ESP1.
// Kalau MQTT_PASSWORD belum diisi, server tetap jalan (halaman web tidak
// ikut mati) tapi perangkat akan menerima "tidak terjangkau".
let mqtt = null;
// Dibuat setelah `states` ada (di bawah), karena bridge perlu menulis state
// perangkat. Dispatcher di bawah memakai opsional `?.` supaya pesan yang tiba
// sebelum bridge siap tidak melempar.
let commandBridge = null;
let esp2TelemetryCollector = null;
const rfidCollector = createRfidCollector({ pool, mqtt: { publish: (t, b) => mqtt?.publish(t, b) } });
const stationCollector = createStationCollector({ pool, mqtt: { publish: (t, b) => mqtt?.publish(t, b) } });

// Satu handler untuk semua topik. PENTING: dispatch berdasarkan TOPIK, bukan
// dengan `collectorA.onMessage(t) ?? collectorB.onMessage(t)`.
const stationTopics = new Set(stationCollector.topics);
const rfidTopics = new Set(rfidCollector.topics);
const commandTopics = new Set([COMMAND_TOPICS.ack, COMMAND_TOPICS.status]);
const esp2TelemetryTopics = new Set([ESP2_TELEMETRY_TOPICS.telemetry]);
const onMqttMessage = (topic, body) => {
  if (rfidTopics.has(topic)) return rfidCollector.onMessage(topic, body);
  if (stationTopics.has(topic)) return stationCollector.onMessage(topic, body);
  // Kedua onMessage bersifat async, jadi hasilnya selalu Promise — dan
  // `Promise ?? x` tidak pernah memilih x. Collector kedua tidak akan pernah
  // dipanggil. Ini pernah terjadi dan membuat telemetri hilang tanpa error.
  if (esp2TelemetryTopics.has(topic)) return esp2TelemetryCollector?.onMessage(topic, body) ?? null;
  if (commandTopics.has(topic)) return commandBridge?.onMessage(topic, body) ?? null;
  console.warn(`[mqtt] tidak ada collector untuk topik ${topic}`);
  return null;
};

if (process.env.MQTT_PASSWORD) {
  mqtt = createMqttClient({
    onConnect: () => mqtt.subscribe([...rfidTopics, ...stationTopics, ...esp2TelemetryTopics, ...commandTopics]),
    onMessage: onMqttMessage,
  });
} else {
  console.warn('[mqtt] MQTT_PASSWORD belum diisi — collector RFID & telemetri tidak aktif.');
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

// ── Keamanan dasar (Fase D-7) ───────────────────────────────────────────────
const isProd = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === '1';

// Percaya header X-Forwarded-* HANYA dari loopback, karena cloudflared berjalan di
// host yang sama. Ini membuat `req.secure` benar untuk request lewat tunnel, tanpa
// membuka kemungkinan klien LAN memalsukan protokol.
app.set('trust proxy', 'loopback');

// Atribut Secure pada cookie ditentukan per-request:
//   - lewat cloudflared (HTTPS)   → Secure aktif
//   - http://127.0.0.1 / LAN      → Secure mati, supaya login lokal tetap jalan
// Kalau dipaksa dari env, salah satu dari dua jalur itu pasti rusak.
const cookieSecure = req => isProd || req.secure;

// Origin yang diizinkan mengirim POST. Diisi dari env (Fase D-1); kalau kosong,
// hanya localhost yang lolos supaya development tetap jalan tanpa konfigurasi.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map(s => s.trim()).filter(Boolean);
const defaultOrigins = [
  `http://127.0.0.1:${process.env.PORT || 3001}`,
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  `http://localhost:${process.env.PORT || 3001}`,
];
const originAllowlist = allowedOrigins.length ? allowedOrigins : defaultOrigins;

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'HEAD'].includes(req.method) && req.get('origin')) {
    if (!originAllowlist.includes(req.get('origin')))
      return res.status(403).json({ error: 'Origin not allowed' });
  }
  next();
});

const now = () => new Date().toISOString();
const hash = token => createHash('sha256').update(token).digest('hex');

// Log aktivitas. Sengaja tidak di-await di semua tempat: kegagalan menulis log
// tidak boleh menggagalkan request pengguna.
function log(source, level, title, detail = '') {
  query(pool, 'INSERT INTO events (timestamp, source, level, title, detail) VALUES ($1,$2,$3,$4,$5)',
    [new Date(), source, level, title, detail])
    .catch(err => console.error('[log] gagal menulis event:', err.message));
}

// ── Boot: seed akun awal (hanya dari env, tidak ada password default di kode) ──
{
  const seeds = [
    ['admin', 'admin', process.env.ADMIN_PASSWORD],
    ['pengamat', 'viewer', process.env.VIEWER_PASSWORD],
  ];
  for (const [name, role, pass] of seeds) {
    if (!pass) continue;
    const exists = await scalar(pool, 'SELECT id FROM users WHERE username = $1', [name]);
    if (!exists) {
      await query(pool, 'INSERT INTO users (username, password_hash, role) VALUES ($1,$2,$3)',
        [name, await bcrypt.hash(pass, 12), role]);
      console.log(`[db] akun awal "${name}" dibuat dari environment`);
    }
  }
  const userCount = Number(await scalar(pool, 'SELECT count(*) FROM users') || 0);
  if (userCount === 0) {
    console.warn('[db] PERINGATAN: belum ada akun. Set ADMIN_PASSWORD di .env lalu restart,');
    console.warn('[db] atau login akan selalu gagal. Tidak ada password default di kode.');
  }
}

// ── Boot: baca state awal dari database ─────────────────────────────────────
const settingSource = await scalar(pool, "SELECT value FROM settings WHERE key='source'");
let source = settingSource || 'simulator';
const planRow = await scalar(pool, "SELECT value FROM settings WHERE key='sorting-plan'");
const defaultPlan = { blue: 'Upper left', red: 'Upper right', yellow: 'Not assigned', unknownPolicy: 'hold' };
let sortingPlan = { ...defaultPlan, ...JSON.parse(planRow || '{}') };
let nextBox = null;
let energy = Number(await scalar(pool,
  "SELECT value FROM measurements WHERE source='simulator' AND sensor_id='energy' ORDER BY timestamp DESC LIMIT 1") || 0);
let offlineReported = false;

const states = {
  simulator: { mode: 'auto', running: false, phase: 'Siap', category: null, angles: [...HOME_ANGLES], lastSeen: null, cycleStart: 0, step: 0 },
  device: { mode: 'manual', running: false, phase: 'Belum terhubung', category: null, angles: [null, null, null, null, null, null], lastSeen: null },
};
const deviceLinks = { sensorStation: null, espNow: null, ps4: null, gamepadSupported: false, updatedAt: null };

// ── "Sedang berjalan" harus masuk akal ─────────────────────────────────────
// Perangkat yang sudah lama tidak melapor tidak mungkin sedang berlari.
// Status retained bisa menyimpan `running: true` dari perangkat yang kemudian
// dimatikan; mempercayainya begitu saja mengunci /api/source dan
// /api/sorting-plan selamanya (409 terus) tanpa jalan keluar dari UI.
// Karena itu `running` perangkat hanya dihitung kalau perangkat memang online.
const ONLINE_MS = 15_000;
const deviceOnline = () => !!states.device.lastSeen
  && Date.now() - Date.parse(states.device.lastSeen) < ONLINE_MS;
const adaYangBerjalan = () => states.simulator.running
  || (states.device.running && deviceOnline());

// Bridge perintah baru bisa dibuat di sini karena butuh `states`.
commandBridge = createCommandBridge({
  pool,
  mqtt: { publish: (t, b, o) => mqtt?.publish(t, b, o) === true },
  states,
  log,
  deviceLinks,
});
esp2TelemetryCollector = createEsp2TelemetryCollector({ pool, states });

// ── Middleware ──────────────────────────────────────────────────────────────
function cookieToken(req) {
  return req.headers.cookie?.split(';').map(s => s.trim())
    .find(s => s.startsWith('clara_session='))?.slice(14);
}

async function user(req, res, next) {
  try {
    const token = cookieToken(req);
    req.user = token
      ? await one(pool,
        `SELECT u.id, u.username, u.role FROM sessions s
           JOIN users u ON s.user_id = u.id
          WHERE s.token_hash = $1 AND s.expires_at > now()`, [hash(token)])
      : null;
    if (!req.user) return res.status(401).json({ error: 'Please sign in first' });
    next();
  } catch (err) { next(err); }
}

function admin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required' });
  next();
}

function device(req, res, next) {
  const provided = Buffer.from(req.get('authorization')?.replace(/^Bearer /, '') || '');
  const expected = Buffer.from(deviceToken);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected))
    return res.status(401).json({ error: 'Token perangkat tidak valid' });
  next();
}

// Bungkus handler async supaya error masuk ke error-middleware Express.
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ── Health ──────────────────────────────────────────────────────────────────
app.get('/api/health', wrap(async (req, res) => {
  const dbOk = await scalar(pool, 'SELECT 1');
  // `queue` = perintah yang belum final. Ini angka yang menentukan apakah
  // tombol Control masih bisa dipakai: selama > 0, POST /api/commands menolak
  // dengan 409 ("wait for the previous command").
  const queue = Number(await scalar(pool,
    "SELECT count(*) FROM commands WHERE status IN ('pending','dispatched')") || 0);
  res.json({
    ok: dbOk === 1,
    service: 'CLARA',
    database: 'PostgreSQL',
    mqtt: mqtt ? (mqtt.state.connected ? 'connected' : 'offline') : 'disabled',
    queue,
  });
}));

// ── Auth ────────────────────────────────────────────────────────────────────
app.post('/api/login', wrap(async (req, res) => {
  const ip = req.ip;
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || password.length > 256)
    return res.status(400).json({ error: 'Kredensial tidak valid' });

  // Rate limit dari database: restart server tidak mereset penghitung.
  const recent = Number(await scalar(pool,
    `SELECT count(*) FROM login_attempts
      WHERE success = false AND method = 'password'
        AND at > now() - interval '10 minutes'
        AND (ip = $1::inet OR username = $2)`, [ip, username]) || 0);
  if (recent >= 15) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 10 menit.' });

  const found = await one(pool, 'SELECT id, username, role, password_hash FROM users WHERE username = $1', [username]);
  const okPass = found ? await bcrypt.compare(password, found.password_hash) : false;

  await query(pool, 'INSERT INTO login_attempts (ip, username, method, success) VALUES ($1::inet,$2,$3,$4)',
    [ip, username, 'password', okPass]).catch(() => {});

  if (!found || !okPass) return res.status(401).json({ error: 'Nama pengguna atau kata sandi salah' });

  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 86400000);
  await query(pool, 'DELETE FROM sessions WHERE expires_at < now()');
  await query(pool, 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)',
    [hash(token), found.id, expiresAt]);

  res.cookie('clara_session', token, { httpOnly: true, sameSite: 'lax', secure: cookieSecure(req), maxAge: 86400000, path: '/' });
  res.json({ id: found.id, username: found.username, role: found.role });
}));

app.get('/api/me', user, (req, res) => res.json(req.user));

app.get('/api/account', user, wrap(async (req, res) => {
  res.json(await one(pool, 'SELECT username, display_name, role FROM users WHERE id = $1', [req.user.id]));
}));

app.post('/api/account', user, wrap(async (req, res) => {
  const { display_name, current_password, new_password } = req.body;
  if (typeof display_name !== 'string' || !display_name.trim() || display_name.trim().length > 60)
    return res.status(400).json({ error: 'Display name must contain 1–60 characters' });

  if (new_password !== undefined && new_password !== '') {
    if (typeof new_password !== 'string' || new_password.length < 10 || new_password.length > 72
      || Buffer.byteLength(new_password) > 72)
      return res.status(400).json({ error: 'New password must contain at least 10 characters and at most 72 bytes' });
    const account = await one(pool, 'SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (typeof current_password !== 'string' || !await bcrypt.compare(current_password, account.password_hash))
      return res.status(400).json({ error: 'Current password is incorrect' });
    const passwordHash = await bcrypt.hash(new_password, 12);
    await query(pool, 'UPDATE users SET display_name = $1, password_hash = $2 WHERE id = $3',
      [display_name.trim(), passwordHash, req.user.id]);
    await query(pool, 'DELETE FROM sessions WHERE user_id = $1', [req.user.id]);
    res.clearCookie('clara_session', { path: '/' });
    return res.json({ ok: true, relogin: true });
  }
  await query(pool, 'UPDATE users SET display_name = $1 WHERE id = $2', [display_name.trim(), req.user.id]);
  res.json({ ok: true });
}));

app.post('/api/logout', user, wrap(async (req, res) => {
  const token = cookieToken(req);
  if (token) await query(pool, 'DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
  res.clearCookie('clara_session', { path: '/' });
  res.json({ ok: true });
}));

// ── Notifikasi ──────────────────────────────────────────────────────────────
app.get('/api/notifications', user, wrap(async (req, res) => {
  const rows = await query(pool,
    `SELECT e.*, CASE WHEN r.event_id IS NULL THEN false ELSE true END AS is_read
       FROM events e
       LEFT JOIN notification_reads r ON r.event_id = e.id AND r.user_id = $1
      WHERE e.level IN ('warning','error')
      ORDER BY e.id DESC LIMIT 100`, [req.user.id]);
  const unread = Number(await scalar(pool,
    `SELECT count(*) FROM events e
      WHERE e.level IN ('warning','error')
        AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.event_id = e.id AND r.user_id = $1)`,
    [req.user.id]) || 0);
  res.json({ rows, unread });
}));

app.post('/api/notifications/read', user, wrap(async (req, res) => {
  if (req.body.all === true) {
    await query(pool,
      `INSERT INTO notification_reads (user_id, event_id)
       SELECT $1, id FROM events WHERE level IN ('warning','error')
       ON CONFLICT DO NOTHING`, [req.user.id]);
  } else {
    if (!Number.isInteger(req.body.id)) return res.status(400).json({ error: 'Invalid notification ID' });
    await query(pool,
      `INSERT INTO notification_reads (user_id, event_id)
       SELECT $1, id FROM events WHERE id = $2 AND level IN ('warning','error')
       ON CONFLICT DO NOTHING`, [req.user.id, req.body.id]);
  }
  res.json({ ok: true });
}));

// ── Filter & riwayat ───────────────────────────────────────────────────────
function filters(req) {
  const days = Number(req.query.days || 1);
  const chosenSource = req.query.source || source;
  const metric = req.query.metric || 'power';
  if (!PERIODS.includes(days) || !['simulator', 'device', 'import'].includes(chosenSource) || !METRICS[metric])
    throw Object.assign(new Error('Invalid filter'), { status: 400 });
  return {
    days, source: chosenSource, metric,
    since: new Date(Date.now() - days * 86400000),
    until: new Date(),
  };
}

async function history(f) {
  const where = 'source = $1 AND sensor_id = $2 AND timestamp >= $3 AND timestamp <= $4';
  const args = [f.source, f.metric, f.since, f.until];
  const stats = await one(pool,
    `SELECT count(*)::int AS count, avg(value)::float8 AS average, min(value)::float8 AS minimum,
            max(value)::float8 AS maximum, min(timestamp) AS first, max(timestamp) AS last
       FROM measurements WHERE ${where}`, args);
  // Grafik diagregasi maksimum ~500 bucket; statistik & ekspor tetap seluruh baris.
  const bucketMs = Math.max(2000, Math.ceil(f.days * 86400000 / 500));
  const points = await query(pool,
    `SELECT date_bin(make_interval(secs => $5), timestamp, '2000-01-01T00:00:00Z'::timestamptz) AS timestamp,
            avg(value)::float8 AS value
       FROM measurements WHERE ${where}
      GROUP BY 1 ORDER BY 1`, [...args, bucketMs / 1000]);
  return { ...f, stats, points, metricInfo: METRICS[f.metric], aggregation: 'Rata-rata per interval', bucketMs };
}

app.get('/api/history', user, wrap(async (req, res) => res.json(await history(filters(req)))));

app.get('/api/dashboard', user, wrap(async (req, res) => {
  const current = states[source];

  const latest = {};
  for (const metric of Object.keys(METRICS)) {
    latest[metric] = await one(pool,
      'SELECT value, timestamp, unit FROM measurements WHERE source = $1 AND sensor_id = $2 ORDER BY timestamp DESC LIMIT 1',
      [source, metric]);
  }

  const since = new Date(); since.setHours(0, 0, 0, 0);
  const cycles = await query(pool,
    `SELECT category, count(*)::int AS count FROM cycles
      WHERE source = $1 AND timestamp >= $2 AND status = 'completed' GROUP BY category`, [source, since]);
  const totals = await one(pool,
    `SELECT count(*)::int AS total, avg(duration)::float8 AS "avgDuration" FROM cycles
      WHERE source = $1 AND timestamp >= $2 AND status = 'completed'`, [source, since]);
  const failures = Number(await scalar(pool,
    `SELECT count(*) FROM cycles WHERE source = $1 AND timestamp >= $2 AND status = 'failed'`,
    [source, since]) || 0);
  const events = await query(pool, 'SELECT * FROM events WHERE source = $1 ORDER BY id DESC LIMIT 8', [source]);
  const recentCycles = await query(pool, 'SELECT * FROM cycles WHERE source = $1 ORDER BY id DESC LIMIT 8', [source]);
  const commands = await query(pool,
    `SELECT c.*, u.username FROM commands c JOIN users u ON c.user_id = u.id
      WHERE c.source = $1 ORDER BY c.id DESC LIMIT 12`, [source]);
  const power = await query(pool,
    `SELECT timestamp, value FROM (
       SELECT timestamp, value FROM measurements
        WHERE source = $1 AND sensor_id = 'power' ORDER BY timestamp DESC LIMIT 90
     ) t ORDER BY timestamp`, [source]);

  res.json({
    source, state: current,
    online: !!current.lastSeen && Date.now() - Date.parse(current.lastSeen) < 15000,
    // Status stasiun sensor (ESP1) dipisah dari `online` di atas, yang mengacu
    // ke ESP2. Dua perangkat berbeda: ESP1 bisa hidup saat lengan robot mati,
    // dan sebaliknya. Tanpa pemisahan ini, halaman sensor menampilkan
    // "perangkat offline" padahal datanya baru masuk beberapa detik lalu.
    stationOnline: (() => {
      const s = stationCollector.lastSeen();
      return !!s && Date.now() - Date.parse(s) < 20000;
    })(),
    latest, cycles, totals, failures, events, recentCycles, commands, power,
    metrics: METRICS, serverTime: now(), sortingPlan, nextBox, links: deviceLinks,
  });
}));

// ── Siklus ──────────────────────────────────────────────────────────────────
app.get('/api/cycles', user, wrap(async (req, res) => {
  const f = filters(req);
  const status = req.query.status || 'all';
  const category = req.query.category || 'all';
  const page = Number(req.query.page || 1);
  if (!['all', 'completed', 'failed'].includes(status) || !['all', ...BOX_COLORS].includes(category)
    || !Number.isInteger(page) || page < 1 || page > 100000)
    return res.status(400).json({ error: 'Invalid cycle filter' });

  const where = `source = $1 AND timestamp >= $2 AND timestamp <= $3
                 AND ($4 = 'all' OR status = $4) AND ($5 = 'all' OR category = $5)`;
  const args = [f.source, f.since, f.until, status, category];
  const stats = await one(pool,
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'completed')::int AS completed,
            count(*) FILTER (WHERE status = 'failed')::int AS failed,
            avg(duration)::float8 AS average
       FROM cycles WHERE ${where}`, args);
  const rows = await query(pool,
    `SELECT * FROM cycles WHERE ${where} ORDER BY id DESC LIMIT 25 OFFSET $6`,
    [...args, (page - 1) * 25]);
  res.json({ rows, stats, page, pages: Math.max(1, Math.ceil(stats.total / 25)) });
}));

// ── Rencana sortir & sumber ────────────────────────────────────────────────
app.get('/api/sorting-plan', user, (req, res) => res.json(sortingPlan));

app.post('/api/sorting-plan', user, admin, wrap(async (req, res) => {
  const hasPending = await scalar(pool, "SELECT id FROM commands WHERE status IN ('pending','dispatched') LIMIT 1");
  if (adaYangBerjalan() || hasPending)
    return res.status(409).json({ error: 'Stop the robot and wait for pending commands first.' });
  const { blue, red, yellow, unknownPolicy } = req.body;
  if ([blue, red, yellow].some(v => typeof v !== 'string' || !v.trim() || v.trim().length > 40)
    || !['hold', 'reject'].includes(unknownPolicy))
    return res.status(400).json({ error: 'Enter a destination for each color and a valid unknown-box policy.' });
  sortingPlan = { blue: blue.trim(), red: red.trim(), yellow: yellow.trim(), unknownPolicy };
  await query(pool,
    `INSERT INTO settings (key, value) VALUES ('sorting-plan', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(sortingPlan)]);
  res.json(sortingPlan);
}));

app.post('/api/simulation/box', user, admin, (req, res) => {
  if (source !== 'simulator') return res.status(409).json({ error: 'Box injection is available in simulation only.' });
  if (!BOX_COLORS.includes(req.body.category)) return res.status(400).json({ error: 'Invalid box color.' });
  nextBox = req.body.category;
  res.json({ nextBox });
});

app.post('/api/source', user, admin, wrap(async (req, res) => {
  if (!['simulator', 'device'].includes(req.body.source))
    return res.status(400).json({ error: 'Invalid data source' });
  const hasPending = await scalar(pool, "SELECT id FROM commands WHERE status IN ('pending','dispatched') LIMIT 1");
  if (adaYangBerjalan() || hasPending)
    return res.status(409).json({ error: 'Stop the robot and wait for pending commands before switching sources' });
  source = req.body.source;
  await query(pool,
    `INSERT INTO settings (key, value) VALUES ('source', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [source]);
  log(source, 'info', 'Data source changed', `Selected by ${req.user.username}`);
  res.json({ source });
}));

// ── RFID: daftar kartu (admin) ──────────────────────────────────────────────
// Kartu didaftarkan lewat web, BUKAN lewat firmware. Firmware ESP1 sengaja
// tidak menyimpan daftar kartu, supaya mencabut akses tidak perlu flashing ulang
// dan supaya UID tidak tersebar di kode yang di-commit.
app.get('/api/rfid/cards', user, wrap(async (req, res) => {
  const rows = await query(pool,
    `SELECT c.uid, c.label, c.role, c.active, c.created_at, c.last_seen,
            (SELECT count(*) FROM rfid_taps t WHERE t.uid = c.uid) AS taps
       FROM rfid_cards c ORDER BY c.label, c.uid`);
  res.json(rows.map(r => ({
    uid: prettyUid(r.uid), label: r.label, role: r.role, active: r.active,
    createdAt: r.created_at, lastSeen: r.last_seen, taps: Number(r.taps),
  })));
}));

app.post('/api/rfid/cards', user, admin, wrap(async (req, res) => {
  const uid = normUid(req.body?.uid);
  if (!uid) return res.status(400).json({ error: 'UID tidak valid (hex 4–32 digit)' });
  const label = String(req.body?.label ?? '').trim();
  if (!label) return res.status(400).json({ error: 'Label wajib diisi' });
  if (label.length > 80) return res.status(400).json({ error: 'Label maksimal 80 karakter' });
  const role = req.body?.role ?? 'operator';
  if (!['admin', 'operator', 'viewer'].includes(role)) return res.status(400).json({ error: 'Role tidak valid' });

  const row = await one(pool,
    `INSERT INTO rfid_cards (uid, label, role, created_by) VALUES ($1,$2,$3,$4)
     ON CONFLICT (uid) DO UPDATE SET label = EXCLUDED.label, role = EXCLUDED.role, active = true
     RETURNING uid, label, role, active`,
    [uid, label, role, req.user.id]);
  log('device', 'info', 'Kartu RFID didaftarkan', `${req.user.username} · ${prettyUid(uid)} · ${label}`);
  res.status(201).json({ uid: prettyUid(row.uid), label: row.label, role: row.role, active: row.active });
}));

app.patch('/api/rfid/cards/:uid', user, admin, wrap(async (req, res) => {
  const uid = normUid(req.params.uid);
  if (!uid) return res.status(400).json({ error: 'UID tidak valid' });
  const row = await one(pool, 'SELECT uid FROM rfid_cards WHERE uid = $1', [uid]);
  if (!row) return res.status(404).json({ error: 'Kartu tidak ditemukan' });

  const sets = [], params = [uid];
  if (req.body?.active !== undefined) {
    if (typeof req.body.active !== 'boolean') return res.status(400).json({ error: 'active harus boolean' });
    params.push(req.body.active); sets.push(`active = $${params.length}`);
  }
  if (req.body?.label !== undefined) {
    const label = String(req.body.label).trim();
    if (!label || label.length > 80) return res.status(400).json({ error: 'Label 1–80 karakter' });
    params.push(label); sets.push(`label = $${params.length}`);
  }
  if (req.body?.role !== undefined) {
    if (!['admin', 'operator', 'viewer'].includes(req.body.role)) return res.status(400).json({ error: 'Role tidak valid' });
    params.push(req.body.role); sets.push(`role = $${params.length}`);
  }
  if (!sets.length) return res.status(400).json({ error: 'Tidak ada yang diubah' });

  const updated = await one(pool,
    `UPDATE rfid_cards SET ${sets.join(', ')} WHERE uid = $1
     RETURNING uid, label, role, active`, params);
  log('device', 'info', 'Kartu RFID diubah', `${req.user.username} · ${prettyUid(uid)}`);
  res.json({ uid: prettyUid(updated.uid), label: updated.label, role: updated.role, active: updated.active });
}));

app.delete('/api/rfid/cards/:uid', user, admin, wrap(async (req, res) => {
  const uid = normUid(req.params.uid);
  if (!uid) return res.status(400).json({ error: 'UID tidak valid' });
  const row = await one(pool, 'DELETE FROM rfid_cards WHERE uid = $1 RETURNING uid', [uid]);
  if (!row) return res.status(404).json({ error: 'Kartu tidak ditemukan' });
  log('device', 'warning', 'Kartu RFID dihapus', `${req.user.username} · ${prettyUid(uid)}`);
  res.json({ ok: true });
}));

app.get('/api/rfid/taps', user, wrap(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  // `since` dipakai mode enroll: browser mencatat id tap terakhir, lalu memantau
  // tap yang lebih baru. Tanpa id, UI tidak bisa membedakan tap lama dari baru.
  const since = Number(req.query.since);
  const useSince = Number.isInteger(since) && since >= 0;

  const rows = useSince
    // DESC lalu dibalik: kalau ada lebih banyak tap baru daripada `limit`,
    // yang diambil harus yang TERBARU (kartu yang barusan ditempel), bukan
    // yang paling lama. Dengan ASC + LIMIT, tap ke-6 dan seterusnya hilang dan
    // UI justru mengisi UID dari tap yang sudah lewat.
    ? (await query(pool,
        `SELECT id, ts, uid, device_id, result, label FROM rfid_taps
          WHERE id > $1 ORDER BY id DESC LIMIT $2`, [since, limit])).reverse()
    : await query(pool,
        `SELECT id, ts, uid, device_id, result, label FROM rfid_taps
          ORDER BY id DESC LIMIT $1`, [limit]);

  res.json(rows.map(r => ({
    id: r.id, ts: r.ts, uid: prettyUid(r.uid), deviceId: r.device_id,
    result: r.result, label: r.label,
  })));
}));

// ── Pembacaan warna mentah (tabel detections) ───────────────────────────────
// Kenapa endpoint terpisah dari /api/history:
//   measurements menyimpan SATU angka per baris (time series), sedangkan
//   detections menyimpan TRIPLET RGB + hasil klasifikasi per objek.
// Mengubah triplet jadi tiga baris measurements akan memaksa grafik menebak
// baris mana milik objek yang sama. Tabelnya sudah ada sejak migrasi 005,
// tapi sampai sekarang tidak pernah bisa dibaca dari web.
app.get('/api/detections', user, wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
  const since = Number(req.query.since);
  const useSince = Number.isInteger(since) && since >= 0;

  const rows = useSince
    ? (await query(pool,
        `SELECT id, device_id, ts, red, green, blue, color_raw, color_bin, exposure
           FROM detections WHERE id > $1 ORDER BY id DESC LIMIT $2`, [since, limit])).reverse()
    : await query(pool,
        `SELECT id, device_id, ts, red, green, blue, color_raw, color_bin, exposure
           FROM detections ORDER BY id DESC LIMIT $1`, [limit]);

  // Ringkasan dihitung di SQL atas SELURUH rentang, bukan hanya `limit` baris
  // terakhir. Tanpa ini, angka "BIRU 108 vs PUTIH 79" akan berubah setiap kali
  // pengguna mengganti limit — laporan yang tidak bisa dipercaya.
  //
  // Jendela BAWAAN 7 hari, bukan "hari ini": sesi pengambilan data sering
  // terjadi beberapa hari lalu, dan ringkasan yang kosong akan menyesatkan
  // saat asistensi ("tidak ada data" padahal ada 210 baris).
  const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 90);
  const sejak = new Date(Date.now() - days * 86400000);

  const ringkas = await query(pool,
    `SELECT color_raw, color_bin, count(*)::int AS n
       FROM detections WHERE ts >= $1 GROUP BY color_raw, color_bin
      ORDER BY n DESC`, [sejak]);

  const jenuh = Number(await scalar(pool,
    `SELECT count(*) FROM detections WHERE ts >= $1 AND red = 255 AND green = 255 AND blue = 255`,
    [sejak]) || 0);
  const total = Number(await scalar(pool,
    'SELECT count(*) FROM detections WHERE ts >= $1', [sejak]) || 0);

  res.json({
    rows: rows.map(r => ({
      id: r.id, deviceId: r.device_id, ts: r.ts,
      r: r.red, g: r.green, b: r.blue,
      colorRaw: r.color_raw, colorBin: r.color_bin, exposure: r.exposure,
    })),
    window: { days, total, saturated: jenuh, classes: ringkas },
  });
}));

// ── Perintah ────────────────────────────────────────────────────────────────
app.post('/api/commands', user, admin, wrap(async (req, res) => {
  const { type, payload = {} } = req.body;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    return res.status(400).json({ error: 'Invalid payload' });
  const current = states[source];
  const error = validateCommand(type, payload, current);
  if (error) return res.status(400).json({ error });
  if (source === 'device' && type === 'mode' && payload.mode === 'gamepad' && !deviceLinks.gamepadSupported)
    return res.status(409).json({ error: 'The robot firmware has not reported PS4 support.' });
  if (source === 'device' && (!current.lastSeen || Date.now() - Date.parse(current.lastSeen) > 15000))
    return res.status(409).json({ error: 'ESP32 offline. Command not sent.' });
  const pending = await scalar(pool,
    "SELECT id FROM commands WHERE source = $1 AND status IN ('pending','dispatched') LIMIT 1", [source]);

  // STOP SELALU DIIZINKAN.
  //
  // Versi sebelumnya menolak SEMUA perintah selama ada yang menggantung —
  // termasuk stop. Akibatnya, kalau ESP2 tidak pernah mengirim ACK, tombol
  // Stop mati selama 30 detik (sampai timeout) justru saat robot sedang
  // bergerak. Penjagaan antrean itu untuk mencegah perintah saling bertabrakan,
  // bukan untuk mencegah berhenti.
  //
  // Perintah yang tertimpa ditandai 'superseded', bukan 'failed': ia tidak
  // gagal, ia digantikan. Bedanya penting saat membaca riwayat.
  if (pending && type !== 'stop')
    return res.status(409).json({ error: 'Wait for the previous command to complete' });
  if (pending && type === 'stop')
    await query(pool,
      `UPDATE commands SET status = 'superseded', updated_at = now(),
              message = 'Digantikan oleh perintah Stop'
        WHERE source = $1 AND status IN ('pending','dispatched')`, [source]);

  const row = await one(pool,
    `INSERT INTO commands (timestamp, updated_at, source, user_id, type, payload, status, message)
     VALUES ($1,$1,$2,$3,$4,$5,'pending','Waiting for execution') RETURNING id`,
    [new Date(), source, req.user.id, type, JSON.stringify(payload)]);

  // Perintah untuk perangkat nyata dikirim lewat MQTT. Kalau broker mati,
  // dispatch() menandai transport 'http' dan status tetap 'pending' — jalur
  // lama GET /api/device/commands masih bisa memungutnya.
  // Simulator tidak lewat sini: siklusnya diproses di tick().
  if (source === 'device' && commandBridge) {
    const result = await commandBridge.dispatch({ id: row.id, type, payload: JSON.stringify(payload) });
    log(source, 'info', 'Command queued', `${req.user.username} · ${type}`);
    return res.status(202).json({ id: row.id, status: 'pending', ...result });
  }

  log(source, 'info', 'Command queued', `${req.user.username} · ${type}`);
  res.status(202).json({ id: row.id, status: 'pending' });
}));

// ── Jog (kontrol keyboard, hold-to-move) ────────────────────────────────────
// Jalur cepat: tanpa PostgreSQL, tanpa ACK. Keselamatan dijaga watchdog 500 ms
// di ESP2 — kalau keepalive berhenti, gerakan berhenti sendiri.
app.post('/api/control/jog', user, admin, wrap(async (req, res) => {
  const current = states[source];
  const invalid = validateJog(req.body, current);
  if (invalid) return res.status(invalid.status).json({ error: invalid.error });
  const { joint, dir } = req.body;
  if (source === 'device') {
    if (!deviceOnline()) return res.status(409).json({ error: 'ESP32 offline. Command not sent.' });
    if (!commandBridge.publishJog({ joint, dir }))
      return res.status(503).json({ error: 'MQTT broker unavailable. Command not sent.' });
    return res.json({ ok: true });
  }
  const step = 5 * dir;
  const targets = joint === 'all' ? [] : [JOG_JOINTS.indexOf(joint)];
  for (const ch of targets) {
    const [lo, hi] = SERVO_LIMITS[ch];
    current.angles[ch] = Math.min(hi, Math.max(lo, current.angles[ch] + step));
  }
  res.json({ ok: true });
}));

// ── Reset hitungan lajur IR ─────────────────────────────────────────────────
// Ini satu-satunya aksi yang MENGHAPUS angka di perangkat, jadi sengaja:
//   - hanya untuk sumber 'device' (simulator tidak punya penghitung fisik)
//   - ditolak kalau perangkat sedang offline — perintah MQTT ke alat yang mati
//     akan hilang tanpa jejak, dan tombol akan tampak berhasil padahal tidak
//   - dicatat ke tabel events, supaya "kenapa grafiknya jatuh ke 0" terjawab
// Konfirmasi akhir tetap datang dari perangkat lewat clara/esp1/event.
const IR_LANES = ['r', 'g', 'b', 'all'];

app.post('/api/ir/reset', user, admin, wrap(async (req, res) => {
  const lane = String(req.body?.lane ?? 'all').toLowerCase();
  if (!IR_LANES.includes(lane))
    return res.status(400).json({ error: 'lane harus r, g, b, atau all' });

  if (source !== 'device')
    return res.status(409).json({ error: 'Reset hanya untuk perangkat fisik. Simulasi tidak punya penghitung lajur.' });

  // lastSeen ESP1, BUKAN states.device (itu milik ESP2). Memakai yang salah
  // membuat tombol menolak saat stasiun hidup, atau mengirim ke alat yang mati.
  const lastSeenStasiun = stationCollector.lastSeen();
  if (!lastSeenStasiun || Date.now() - Date.parse(lastSeenStasiun) > 15000)
    return res.status(409).json({ error: 'ESP1 offline. Perintah reset tidak dikirim.' });

  if (!mqtt || !mqtt.publish('clara/esp1/cmd', { cmd: 'reset', lane }))
    return res.status(503).json({ error: 'Broker MQTT tidak tersedia. Perintah tidak terkirim.' });

  log(source, 'warning', 'Reset hitungan lajur diminta',
    `${req.user.username} · ${lane === 'all' ? 'ketiga lajur' : `lajur ${lane.toUpperCase()}`}`);
  res.status(202).json({ ok: true, lane, note: 'Perintah dikirim. Konfirmasi datang dari perangkat.' });
}));

// ── Laporan & ekspor ───────────────────────────────────────────────────────
app.get('/api/reports', user, wrap(async (req, res) => {
  const f = filters(req);
  const metrics = [];
  for (const metric of Object.keys(METRICS)) metrics.push({ metric, ...await history({ ...f, metric }) });
  const cycles = await query(pool,
    `SELECT category, status, disposition, count(*)::int AS count, avg(duration)::float8 AS duration
       FROM cycles WHERE source = $1 AND timestamp >= $2 AND timestamp <= $3
      GROUP BY category, status, disposition`, [f.source, f.since, f.until]);
  res.json({ ...f, generated: now(), metrics, cycles });
}));

app.get('/api/export', user, wrap(async (req, res) => {
  const f = filters(req);
  const rows = await query(pool,
    `SELECT device_id, sensor_id, value, unit, timestamp, source FROM measurements
      WHERE source = $1 AND sensor_id = $2 AND timestamp >= $3 AND timestamp <= $4
      ORDER BY timestamp`, [f.source, f.metric, f.since, f.until]);
  const keys = ['device_id', 'sensor_id', 'value', 'unit', 'timestamp', 'source'];
  res.setHeader('Content-Disposition', `attachment; filename="clara-${f.metric}-${f.days}hari.csv"`);
  res.type('text/csv').send('\uFEFF' + [keys.join(','),
    ...rows.map(r => keys.map(k => csvCell(k === 'timestamp' ? new Date(r[k]).toISOString() : r[k])).join(','))].join('\r\n'));
}));

// ── Import XLSX ────────────────────────────────────────────────────────────
const columns = ['device_id', 'sensor_id', 'value', 'unit', 'timestamp'];

app.get('/api/import/template', user, (req, res, next) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Pengukuran');
  sheet.columns = columns.map(key => ({ header: key, key, width: key === 'timestamp' ? 30 : 20 }));
  sheet.getRow(1).font = { bold: true };
  const help = workbook.addWorksheet('Petunjuk');
  help.addRow(['Isi sheet Pengukuran. Timestamp ISO 8601 UTC, contoh: 2026-11-22T10:00:00.000Z.']);
  help.addRow(['sensor_id', 'unit', 'minimum', 'maksimum']);
  for (const [key, m] of Object.entries(METRICS)) help.addRow([key, m.unit, m.min, m.max]);
  help.addRow(['Seluruh data impor diberi sumber import; tidak menjadi pembacaan live.']);
  help.addRow(['Maksimal 5000 baris. Duplikat device_id + sensor_id + timestamp dilewati.']);
  res.setHeader('Content-Disposition', 'attachment; filename="CLARA-template.xlsx"');
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  workbook.xlsx.writeBuffer().then(buffer => res.send(buffer)).catch(next);
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
const previews = new Map();

app.post('/api/import/preview', user, admin, upload.single('file'), wrap(async (req, res) => {
  if (!req.file || !req.file.originalname.toLowerCase().endsWith('.xlsx'))
    return res.status(400).json({ error: 'Upload an .xlsx file, up to 2 MB' });
  const book = new ExcelJS.Workbook();
  try { await book.xlsx.load(req.file.buffer); } catch { return res.status(400).json({ error: 'Unable to read this Excel file' }); }
  const sheet = book.getWorksheet('Pengukuran');
  if (!sheet || columns.some((key, i) => sheet.getRow(1).getCell(i + 1).value !== key))
    return res.status(400).json({ error: 'Use the sheet and columns from the CLARA template' });
  if (sheet.rowCount > 5001) return res.status(400).json({ error: 'Maximum 5,000 rows per import' });

  const rows = []; const errors = []; let duplicates = 0; const seen = new Set();
  for (let number = 2; number <= sheet.rowCount; number++) {
    const row = sheet.getRow(number);
    const record = Object.fromEntries(columns.map((key, i) => [key, row.getCell(i + 1).value]));
    if (record.timestamp instanceof Date) record.timestamp = record.timestamp.toISOString();
    const issues = validateMeasurement(record);
    if (issues.length) { errors.push({ row: number, errors: issues }); continue; }
    record.timestamp = new Date(record.timestamp).toISOString();
    const key = `${record.device_id}|${record.sensor_id}|${record.timestamp}`;
    if (seen.has(key)) { duplicates++; continue; }
    const exists = await scalar(pool,
      "SELECT id FROM measurements WHERE device_id = $1 AND sensor_id = $2 AND timestamp = $3 AND source = 'import' LIMIT 1",
      [record.device_id, record.sensor_id, new Date(record.timestamp)]);
    if (exists) { duplicates++; continue; }
    rows.push(record); seen.add(key);
  }

  const token = randomBytes(16).toString('hex');
  for (const [key, p] of previews) if (p.expires < Date.now()) previews.delete(key);
  previews.set(token, { userId: req.user.id, rows, errors, expires: Date.now() + 600000 });
  res.json({ token, valid: rows.length, duplicates, invalid: errors.length, errors: errors.slice(0, 30), sample: rows.slice(0, 5) });
}));

app.post('/api/import/commit', user, admin, wrap(async (req, res) => {
  const preview = previews.get(req.body.token);
  if (!preview || preview.userId !== req.user.id || preview.expires < Date.now())
    return res.status(400).json({ error: 'Preview expired. Upload the file again.' });
  if (preview.errors.length || !preview.rows.length)
    return res.status(400).json({ error: 'Correct all invalid rows before importing' });

  const inserted = await tx(pool, async client => {
    let n = 0;
    for (const row of preview.rows) {
      const r = await client.query(
        `INSERT INTO measurements (device_id, sensor_id, value, unit, timestamp, source)
         VALUES ($1,$2,$3,$4,$5,'import') ON CONFLICT DO NOTHING`,
        [row.device_id, row.sensor_id, row.value, row.unit, new Date(row.timestamp)]);
      n += r.rowCount;
    }
    return n;
  });
  previews.delete(req.body.token);
  log('import', 'info', 'Historical data imported', `${inserted} rows by ${req.user.username}`);
  res.json({ inserted, skipped: preview.rows.length - inserted });
}));

// ── Kontrak perangkat (HTTP lama; akan digantikan MQTT) ────────────────────
app.post('/api/device/telemetry', device, wrap(async (req, res) => {
  const { device_id = 'CLARA-ESP32', timestamp = now(), measurements, state } = req.body;
  if (!measurements || typeof measurements !== 'object' || Array.isArray(measurements) || !Object.keys(measurements).length)
    return res.status(400).json({ error: 'measurements wajib diisi' });
  const rows = Object.entries(measurements).map(([sensor_id, value]) => ({
    device_id, sensor_id, value, unit: METRICS[sensor_id]?.unit, timestamp,
  }));
  const issues = rows.flatMap(r => validateMeasurement(r));
  if (Math.abs(Date.now() - Date.parse(timestamp)) > 60000)
    issues.push('Telemetri live harus berada dalam 60 detik dari waktu server');
  if (state && (typeof state !== 'object' || Array.isArray(state))) issues.push('state harus berupa object');
  if (state?.mode !== undefined && !['auto', 'manual', 'gamepad'].includes(state.mode)) issues.push('state.mode tidak valid');
  if (state?.running !== undefined && typeof state.running !== 'boolean') issues.push('state.running harus boolean');
  if (state?.phase !== undefined && (typeof state.phase !== 'string' || state.phase.length > 80)) issues.push('state.phase tidak valid');
  if (state?.category !== undefined && ![...BOX_COLORS, null].includes(state.category)) issues.push('state.category tidak valid');
  if (state?.angles !== undefined && (!Array.isArray(state.angles) || state.angles.length !== 6
    || state.angles.some(v => v !== null && (!Number.isFinite(v) || v < 0 || v > 180))))
    issues.push('state.angles harus berisi enam sudut perintah atau null');
  const links = req.body.links;
  if (links !== undefined && (!links || typeof links !== 'object' || Array.isArray(links))) issues.push('links must be an object');
  if (links && typeof links === 'object')
    for (const key of ['sensorStation', 'espNow', 'ps4', 'gamepadSupported'])
      if (links[key] !== undefined && typeof links[key] !== 'boolean') issues.push(`links.${key} must be boolean`);
  if (issues.length) return res.status(400).json({ error: issues.join('; ') });

  await tx(pool, async client => {
    for (const r of rows) {
      await client.query(
        `INSERT INTO measurements (device_id, sensor_id, value, unit, timestamp, source)
         VALUES ($1,$2,$3,$4,$5,'device') ON CONFLICT DO NOTHING`,
        [r.device_id, r.sensor_id, r.value, r.unit, new Date(r.timestamp)]);
    }
  });

  if (state) for (const key of ['mode', 'running', 'phase', 'category', 'angles'])
    if (state[key] !== undefined) states.device[key] = state[key];
  const wasOffline = !states.device.lastSeen || Date.now() - Date.parse(states.device.lastSeen) > 15000;
  states.device.lastSeen = now();
  // Field link yang dihilangkan = unknown, bukan mempertahankan status basi.
  Object.assign(deviceLinks, {
    sensorStation: links?.sensorStation ?? null,
    espNow: links?.espNow ?? null,
    ps4: links?.ps4 ?? null,
    gamepadSupported: links?.gamepadSupported === true,
    updatedAt: now(),
  });
  if (wasOffline) log('device', 'success', 'ESP32 connected', device_id);
  res.json({ ok: true, serverTime: now() });
}));

app.get('/api/device/commands', device, wrap(async (req, res) => {
  // Kirim ulang perintah dispatched sampai ACK; firmware wajib deduplikasi per id.
  //
  // `transport IS DISTINCT FROM 'mqtt'` WAJIB: perintah yang sudah dipublish
  // ke clara/esp2/cmd tidak boleh ikut dipungut di sini. Tanpa penjagaan ini
  // perangkat menerima perintah yang sama dua kali — sekali lewat MQTT,
  // sekali lewat HTTP. `IS DISTINCT FROM` dipakai (bukan `<>`) karena baris
  // lama punya transport NULL, dan `NULL <> 'mqtt'` bernilai NULL (bukan true),
  // sehingga perintah lama justru akan hilang dari jalur ini.
  const rows = await query(pool,
    `SELECT id, type, payload, timestamp FROM commands
      WHERE source = 'device' AND status IN ('pending','dispatched')
        AND transport IS DISTINCT FROM 'mqtt'
      ORDER BY id LIMIT 5`);
  for (const row of rows) {
    await query(pool,
      `UPDATE commands SET status = 'dispatched', transport = COALESCE(transport, 'http'),
              updated_at = now(), message = 'Dikirim lewat HTTP; menunggu ACK'
        WHERE id = $1 AND status = 'pending'`, [row.id]);
  }
  res.json(rows.map(row => ({ ...row, payload: JSON.parse(row.payload) })));
}));

app.post('/api/device/commands/:id/ack', device, wrap(async (req, res) => {
  const { status, message = '' } = req.body;
  if (!['completed', 'failed'].includes(status) || typeof message !== 'string' || message.length > 500)
    return res.status(400).json({ error: 'ACK tidak valid' });
  const existing = await one(pool, "SELECT * FROM commands WHERE id = $1 AND source = 'device'", [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Perintah tidak ditemukan' });
  if (existing.status === status) return res.json({ ok: true, duplicate: true });
  if (!['pending', 'dispatched'].includes(existing.status))
    return res.status(409).json({ error: 'Perintah sudah final atau kedaluwarsa' });
  await query(pool, 'UPDATE commands SET status = $1, updated_at = now(), message = $2 WHERE id = $3',
    [status, message, existing.id]);
  log('device', status === 'completed' ? 'success' : 'warning', 'ESP32 command result',
    `${existing.type}: ${message || status}`);
  res.json({ ok: true });
}));

app.post('/api/device/cycles', device, wrap(async (req, res) => {
  const { category, duration, status, disposition = 'sorted' } = req.body;
  if (!BOX_COLORS.includes(category) || !['completed', 'failed'].includes(status)
    || !Number.isFinite(duration) || duration < 0 || duration > 3600)
    return res.status(400).json({ error: 'Data siklus tidak valid' });
  if (!['sorted', 'rejected'].includes(disposition)) return res.status(400).json({ error: 'Invalid cycle disposition' });
  await query(pool,
    `INSERT INTO cycles (timestamp, source, category, duration, status, disposition)
     VALUES (now(), 'device', $1, $2, $3, $4)`, [category, duration, status, disposition]);
  log('device', status === 'completed' ? 'success' : 'warning',
    status === 'completed' ? 'Cycle completed' : 'Cycle failed', category);
  res.status(201).json({ ok: true });
}));

// ── Simulator loop ──────────────────────────────────────────────────────────
const insertMeasurement = (client, deviceId, sensorId, value, unit, at, src) => client.query(
  `INSERT INTO measurements (device_id, sensor_id, value, unit, timestamp, source)
   VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
  [deviceId, sensorId, value, unit, at, src]);

let lastTick = Date.now();

async function tick() {
  try {
    if (states.device.lastSeen && Date.now() - Date.parse(states.device.lastSeen) > 15000 && !offlineReported) {
      log('device', 'warning', 'ESP32 disconnected', 'No telemetry received for more than 15 seconds.');
      offlineReported = true;
    }
    if (states.device.lastSeen && Date.now() - Date.parse(states.device.lastSeen) <= 15000) offlineReported = false;

    const timestamp = new Date();
    const elapsed = (Date.now() - lastTick) / 3600000;
    lastTick = Date.now();
    const s = states.simulator;

    const pending = await query(pool, "SELECT * FROM commands WHERE source = 'simulator' AND status = 'pending' ORDER BY id");
    for (const command of pending) {
      const p = JSON.parse(command.payload);
      if (command.type === 'start') { s.running = true; s.step = 0; s.cycleStart = Date.now(); }
      if (command.type === 'stop') {
        if (s.running && s.step > 0) {
          await query(pool,
            `INSERT INTO cycles (timestamp, source, category, duration, status)
             VALUES ($1,'simulator',$2,$3,'failed')`,
            [timestamp, s.category || 'Tidak dikenal', (Date.now() - s.cycleStart) / 1000]);
        }
        s.running = false; s.step = 0; s.phase = 'Siap';
      }
      if (command.type === 'mode') s.mode = p.mode;
      if (command.type === 'servo') s.angles[p.channel] = p.angle;
      if (command.type === 'home') s.angles = [...HOME_ANGLES];
      const message = command.type === 'diagnostic'
        ? `Channel ${p.channel} test simulated; not a physical servo inspection`
        : command.type === 'calibrate'
          ? 'TCS34725 calibration simulated'
          : command.type === 'color'
            ? 'TCS34725 color read simulated'
            : 'Executed by simulator';
      await query(pool, "UPDATE commands SET status = 'completed', updated_at = now(), message = $1 WHERE id = $2",
        [message, command.id]);
      log('simulator', 'success',
        command.type === 'diagnostic' ? 'Simulated test completed' : 'Command completed', message);
    }

    if (s.running) {
      s.step = (s.step + 1) % 8; s.phase = PHASES[s.step];
      if (s.step === 1) { s.cycleStart = Date.now(); s.category = null; }
      if (s.step === 2) {
        s.category = nextBox || ACCEPTED_COLORS[Math.floor(Math.random() * ACCEPTED_COLORS.length)];
        nextBox = null;
        if (!ACCEPTED_COLORS.includes(s.category) && sortingPlan.unknownPolicy === 'hold') {
          s.running = false; s.phase = 'Awaiting removal';
          log('simulator', 'warning', 'Unknown box at pickup',
            `${s.category}: remove the box before restarting. No pickup was performed.`);
        }
      }
      if (s.step === 0) {
        const duration = (Date.now() - s.cycleStart) / 1000;
        const disposition = ACCEPTED_COLORS.includes(s.category) ? 'sorted' : 'rejected';
        await query(pool,
          `INSERT INTO cycles (timestamp, source, category, duration, status, disposition)
           VALUES ($1,'simulator',$2,$3,'completed',$4)`, [timestamp, s.category, duration, disposition]);
        log('simulator', 'success',
          disposition === 'rejected' ? 'Box moved to reject tray' : 'Sorting cycle completed',
          `${s.category} · ${duration.toFixed(1)} sec`);
      }
      const target = !ACCEPTED_COLORS.includes(s.category) ? 170 : s.category === 'Merah' ? 35 : s.category === 'Kuning' ? 90 : 145;
      if (s.running) s.angles = [[90,90,90,90,90,30],[90,80,105,90,90,30],[90,80,105,90,90,30],[90,65,120,90,105,70],[90,85,95,90,85,70],[target,85,95,90,85,70],[target,70,110,90,100,30],[90,90,90,90,90,30]][s.step].reverse(); // urutan lama Dasar..Capit -> CH0 Capit..CH5 Dasar
    }

    const voltage = 5.04 + (Math.random() - .5) * .06 - (s.running ? .08 : 0);
    const current = (s.running ? .8 + Math.sin(s.step * Math.PI / 7) * 1.8 : .24) + Math.random() * .12;
    const power = voltage * current;
    if (source === 'simulator') energy += power * elapsed;
    const values = {
      voltage, current, power, energy,
      grip_force: s.running && s.step >= 3 && s.step <= 5 ? 2.3 + Math.random() * .25 : 0,
      presence: (s.running && s.step >= 1 && s.step <= 3) || s.phase === 'Awaiting removal' ? 1 : 0,
      red: ['Merah', 'Kuning'].includes(s.category) ? 235 : s.category === 'Hitam' ? 8 : 42,
      green: ['Hijau', 'Kuning'].includes(s.category) ? 224 : s.category === 'Hitam' ? 8 : 48,
      blue: s.category === 'Biru' ? 242 : s.category === 'Hitam' ? 8 : 37,
    };

    if (source === 'simulator') {
      await tx(pool, async client => {
        for (const [key, value] of Object.entries(values)) {
          await insertMeasurement(client, 'CLARA-SIM', key, Number(value.toFixed(4)), METRICS[key].unit, timestamp, 'simulator');
        }
      });
      s.lastSeen = timestamp.toISOString();
    }

    const expired = await query(pool,
      `SELECT * FROM commands WHERE status IN ('pending','dispatched') AND source = 'device' AND timestamp < $1`,
      [new Date(Date.now() - 30000)]);
    for (const command of expired) {
      await query(pool,
        `UPDATE commands SET status = 'failed', updated_at = now(),
                message = 'Timeout: tidak ada ACK dalam 30 detik' WHERE id = $1`, [command.id]);
      log('device', 'warning', 'Command timed out', `#${command.id} · ${command.type}`);
    }
  } catch (err) {
    console.error('[tick]', err.message);
  }
}

// Proses otomatis tidak dilanjutkan setelah restart server.
await query(pool,
  "UPDATE commands SET status = 'failed', message = 'Server dimulai ulang sebelum konfirmasi', updated_at = now() WHERE status IN ('pending','dispatched')");
log('simulator', 'info', 'CLARA ready', 'Simulation is stored separately from hardware and imported data.');
await tick();
const timer = setInterval(tick, 2000);

// ── Static & error handling ────────────────────────────────────────────────
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan' }));
if (existsSync(path.join(root, 'dist'))) {
  app.use(express.static(path.join(root, 'dist')));
  app.get('/{*splat}', (req, res) => res.sendFile(path.join(root, 'dist/index.html')));
}
app.use((error, req, res, next) => {
  console.error(error.message);
  res.status(error.status || (error instanceof multer.MulterError ? 400 : 500))
    .json({ error: error.status ? error.message : error instanceof multer.MulterError ? 'File terlalu besar atau unggahan tidak valid' : 'Terjadi kesalahan pada server' });
});

const server = app.listen(Number(process.env.PORT || 3001), process.env.HOST || '127.0.0.1',
  () => console.log(`CLARA API: http://${process.env.HOST || '127.0.0.1'}:${process.env.PORT || 3001}`));

async function shutdown() {
  clearInterval(timer);
  await mqtt?.end().catch(() => {});
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
