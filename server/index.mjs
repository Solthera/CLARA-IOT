import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import bcrypt from 'bcryptjs';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.mjs';
import { METRICS, PERIODS, PHASES, BOX_COLORS, ACCEPTED_COLORS, validateMeasurement, validateCommand, csvCell } from './domain.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = process.env.DATABASE_PATH || path.join(root, 'data/clara.sqlite');
const db = createDatabase(dbPath);
const tokenPath = path.join(path.dirname(dbPath), 'device-token.txt');
mkdirSync(path.dirname(tokenPath), { recursive: true });
const deviceToken = process.env.DEVICE_TOKEN || (existsSync(tokenPath) ? readFileSync(tokenPath, 'utf8').trim() : randomBytes(32).toString('hex'));
if (!process.env.DEVICE_TOKEN && !existsSync(tokenPath)) writeFileSync(tokenPath, deviceToken);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

// ── Keamanan dasar (Fase D-7) ───────────────────────────────────────────────
const isProd = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === '1';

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
const log = (source, level, title, detail = '') => db.prepare('INSERT INTO events(timestamp,source,level,title,detail) VALUES(?,?,?,?,?)').run(now(), source, level, title, detail);
const put = db.prepare('INSERT OR IGNORE INTO measurements(device_id,sensor_id,value,unit,timestamp,source) VALUES(?,?,?,?,?,?)');
const setting = db.prepare('SELECT value FROM settings WHERE key=?').get('source');
let source = setting?.value || 'simulator';
const states = {
  simulator: { mode: 'auto', running: false, phase: 'Siap', category: null, angles: [90, 90, 90, 90, 90, 90], lastSeen: null, cycleStart: 0, step: 0 },
  device: { mode: 'manual', running: false, phase: 'Belum terhubung', category: null, angles: [null, null, null, null, null, null], lastSeen: null },
};
const defaultPlan = { blue: 'Upper left', red: 'Upper right', yellow: 'Not assigned', unknownPolicy: 'hold' };
let sortingPlan = { ...defaultPlan, ...JSON.parse(db.prepare("SELECT value FROM settings WHERE key='sorting-plan'").get()?.value || '{}') };
let nextBox = null;
const deviceLinks = { sensorStation: null, espNow: null, ps4: null, gamepadSupported: false, updatedAt: null };
let energy = db.prepare("SELECT value FROM measurements WHERE source='simulator' AND sensor_id='energy' ORDER BY timestamp DESC LIMIT 1").get()?.value || 0;
const attempts = new Map();
function user(req, res, next) {
  const token = req.headers.cookie?.split(';').map(s => s.trim()).find(s => s.startsWith('clara_session='))?.slice(14);
  req.user = token ? db.prepare('SELECT u.id,u.username,u.role FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token=? AND s.expires>?').get(hash(token), Date.now()) : null;
  if (!req.user) return res.status(401).json({ error: 'Please sign in first' });
  next();
}
function admin(req, res, next) { if (req.user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required' }); next(); }
function device(req, res, next) {
  const provided = Buffer.from(req.get('authorization')?.replace(/^Bearer /, '') || '');
  const expected = Buffer.from(deviceToken);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return res.status(401).json({ error: 'Token perangkat tidak valid' });
  next();
}
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'CLARA', database: 'SQLite' }));
app.post('/api/login', async (req, res) => {
  const key = req.ip;
  let attempt = attempts.get(key);
  if (!attempt || attempt.until < Date.now()) { attempt = { count: 0, until: Date.now() + 600000 }; attempts.set(key, attempt); }
  if (attempt.count >= 15) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 10 menit.' });
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || password.length > 256) return res.status(400).json({ error: 'Kredensial tidak valid' });
  const found = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!found || !await bcrypt.compare(password, found.password)) { attempt.count++; return res.status(401).json({ error: 'Nama pengguna atau kata sandi salah' }); }
  attempts.delete(key);
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token), found.id, Date.now() + 86400000);
  res.cookie('clara_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 86400000,
    path: '/',
  });
  res.json({ id: found.id, username: found.username, role: found.role });
});
app.get('/api/me', user, (req, res) => res.json(req.user));
app.get('/api/account', user, (req, res) => res.json(db.prepare('SELECT username,display_name,role FROM users WHERE id=?').get(req.user.id)));
app.post('/api/account', user, async (req, res) => {
  const { display_name, current_password, new_password } = req.body;
  if (typeof display_name !== 'string' || !display_name.trim() || display_name.trim().length > 60) return res.status(400).json({ error: 'Display name must contain 1–60 characters' });
  if (new_password !== undefined && new_password !== '') {
    if (typeof new_password !== 'string' || new_password.length < 10 || new_password.length > 72 || Buffer.byteLength(new_password) > 72) return res.status(400).json({ error: 'New password must contain at least 10 characters and at most 72 bytes' });
    const account = db.prepare('SELECT password FROM users WHERE id=?').get(req.user.id);
    if (typeof current_password !== 'string' || !await bcrypt.compare(current_password, account.password)) return res.status(400).json({ error: 'Current password is incorrect' });
    const password = await bcrypt.hash(new_password, 12);
    db.prepare('UPDATE users SET display_name=?,password=? WHERE id=?').run(display_name.trim(), password, req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id);
    res.clearCookie('clara_session', { path: '/' });
    return res.json({ ok: true, relogin: true });
  }
  db.prepare('UPDATE users SET display_name=? WHERE id=?').run(display_name.trim(), req.user.id);
  res.json({ ok: true });
});
app.get('/api/notifications', user, (req, res) => {
  const rows = db.prepare("SELECT e.*, CASE WHEN r.event_id IS NULL THEN 0 ELSE 1 END is_read FROM events e LEFT JOIN notification_reads r ON r.event_id=e.id AND r.user_id=? WHERE e.level IN ('warning','error') ORDER BY e.id DESC LIMIT 100").all(req.user.id);
  const unread = db.prepare("SELECT COUNT(*) count FROM events e WHERE e.level IN ('warning','error') AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.event_id=e.id AND r.user_id=?)").get(req.user.id).count;
  res.json({ rows, unread });
});
app.post('/api/notifications/read', user, (req, res) => {
  if (req.body.all === true) db.prepare("INSERT OR IGNORE INTO notification_reads SELECT ?,id FROM events WHERE level IN ('warning','error')").run(req.user.id);
  else {
    if (!Number.isInteger(req.body.id)) return res.status(400).json({ error: 'Invalid notification ID' });
    db.prepare("INSERT OR IGNORE INTO notification_reads SELECT ?,id FROM events WHERE id=? AND level IN ('warning','error')").run(req.user.id, req.body.id);
  }
  res.json({ ok: true });
});
app.get('/api/cycles', user, (req, res) => {
  const f = filters(req);
  const status = req.query.status || 'all';
  const category = req.query.category || 'all';
  const page = Number(req.query.page || 1);
  if (!['all','completed','failed'].includes(status) || !['all',...BOX_COLORS].includes(category) || !Number.isInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: 'Invalid cycle filter' });
  const where = "source=? AND timestamp>=? AND timestamp<=? AND (?='all' OR status=?) AND (?='all' OR category=?)";
  const args = [f.source, f.since, f.until, status, status, category, category];
  const stats = db.prepare(`SELECT COUNT(*) total, SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) completed, SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) failed, AVG(duration) average FROM cycles WHERE ${where}`).get(...args);
  const rows = db.prepare(`SELECT * FROM cycles WHERE ${where} ORDER BY id DESC LIMIT 25 OFFSET ?`).all(...args, (page - 1) * 25);
  res.json({ rows, stats, page, pages: Math.max(1, Math.ceil(stats.total / 25)) });
});
app.post('/api/logout', user, (req, res) => {
  const token = req.headers.cookie?.split(';').map(s => s.trim()).find(s => s.startsWith('clara_session='))?.slice(14);
  if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token));
  res.clearCookie('clara_session', { path: '/' }); res.json({ ok: true });
});
function filters(req) {
  const days = Number(req.query.days || 1);
  const chosenSource = req.query.source || source;
  const metric = req.query.metric || 'power';
  if (!PERIODS.includes(days) || !['simulator', 'device', 'import'].includes(chosenSource) || !METRICS[metric]) throw Object.assign(new Error('Invalid filter'), { status: 400 });
  return { days, source: chosenSource, metric, since: new Date(Date.now() - days * 86400000).toISOString(), until: now() };
}
function history(f) {
  const where = 'source=? AND sensor_id=? AND timestamp>=? AND timestamp<=?';
  const args = [f.source, f.metric, f.since, f.until];
  const stats = db.prepare(`SELECT COUNT(*) count, AVG(value) average, MIN(value) minimum, MAX(value) maximum, MIN(timestamp) first, MAX(timestamp) last FROM measurements WHERE ${where}`).get(...args);
  // Grafik di-agregasi maksimum ~500 bucket; statistik dan ekspor tetap menggunakan seluruh baris.
  const bucketMs = Math.max(2000, Math.ceil(f.days * 86400000 / 500));
  const points = db.prepare(`SELECT MIN(timestamp) timestamp, AVG(value) value FROM measurements WHERE ${where} GROUP BY CAST((julianday(timestamp)-2440587.5)*86400000 / ? AS INTEGER) ORDER BY timestamp`).all(...args, bucketMs);
  return { ...f, stats, points, metricInfo: METRICS[f.metric], aggregation: 'Rata-rata per interval', bucketMs };
}
app.get('/api/history', user, (req, res) => res.json(history(filters(req))));
app.get('/api/dashboard', user, (req, res) => {
  const current = states[source];
  const latest = {};
  for (const metric of Object.keys(METRICS)) latest[metric] = db.prepare('SELECT value,timestamp,unit FROM measurements WHERE source=? AND sensor_id=? ORDER BY timestamp DESC LIMIT 1').get(source, metric) || null;
  const since = new Date(); since.setHours(0, 0, 0, 0);
  const cycles = db.prepare('SELECT category,COUNT(*) count FROM cycles WHERE source=? AND timestamp>=? AND status=? GROUP BY category').all(source, since.toISOString(), 'completed');
  const totals = db.prepare('SELECT COUNT(*) total,AVG(duration) avgDuration FROM cycles WHERE source=? AND timestamp>=? AND status=?').get(source, since.toISOString(), 'completed');
  const failures = db.prepare('SELECT COUNT(*) count FROM cycles WHERE source=? AND timestamp>=? AND status=?').get(source, since.toISOString(), 'failed');
  const events = db.prepare('SELECT * FROM events WHERE source=? ORDER BY id DESC LIMIT 8').all(source);
  const recentCycles = db.prepare('SELECT * FROM cycles WHERE source=? ORDER BY id DESC LIMIT 8').all(source);
  const commands = db.prepare('SELECT c.*,u.username FROM commands c JOIN users u ON c.user_id=u.id WHERE source=? ORDER BY c.id DESC LIMIT 12').all(source);
  const power = db.prepare("SELECT timestamp,value FROM (SELECT timestamp,value FROM measurements WHERE source=? AND sensor_id='power' ORDER BY timestamp DESC LIMIT 90) ORDER BY timestamp").all(source);
  res.json({ source, state: current, online: !!current.lastSeen && Date.now() - Date.parse(current.lastSeen) < 15000, latest, cycles, totals, failures: failures.count, events, recentCycles, commands, power, metrics: METRICS, serverTime: now(), sortingPlan, nextBox, links: deviceLinks });
});
app.get('/api/sorting-plan', user, (req, res) => res.json(sortingPlan));
app.post('/api/sorting-plan', user, admin, (req, res) => {
  if (Object.values(states).some(s => s.running) || db.prepare("SELECT id FROM commands WHERE status IN ('pending','dispatched')").get()) return res.status(409).json({ error: 'Stop the robot and wait for pending commands first.' });
  const { blue, red, yellow, unknownPolicy } = req.body;
  if ([blue, red, yellow].some(v => typeof v !== 'string' || !v.trim() || v.trim().length > 40) || !['hold', 'reject'].includes(unknownPolicy)) return res.status(400).json({ error: 'Enter a destination for each color and a valid unknown-box policy.' });
  sortingPlan = { blue: blue.trim(), red: red.trim(), yellow: yellow.trim(), unknownPolicy };
  db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('sorting-plan', JSON.stringify(sortingPlan));
  res.json(sortingPlan);
});
app.post('/api/simulation/box', user, admin, (req, res) => {
  if (source !== 'simulator') return res.status(409).json({ error: 'Box injection is available in simulation only.' });
  if (!BOX_COLORS.includes(req.body.category)) return res.status(400).json({ error: 'Invalid box color.' });
  nextBox = req.body.category;
  res.json({ nextBox });
});
app.post('/api/source', user, admin, (req, res) => {
  if (!['simulator', 'device'].includes(req.body.source)) return res.status(400).json({ error: 'Invalid data source' });
  if (Object.values(states).some(s => s.running) || db.prepare("SELECT id FROM commands WHERE status IN ('pending','dispatched')").get()) return res.status(409).json({ error: 'Stop the robot and wait for pending commands before switching sources' });
  source = req.body.source;
  db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('source', source);
  log(source, 'info', 'Data source changed', `Selected by ${req.user.username}`);
  res.json({ source });
});
app.post('/api/commands', user, admin, (req, res) => {
  const { type, payload = {} } = req.body;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return res.status(400).json({ error: 'Invalid payload' });
  const current = states[source];
  const error = validateCommand(type, payload, current);
  if (error) return res.status(400).json({ error });
  if (source === 'device' && type === 'mode' && payload.mode === 'gamepad' && !deviceLinks.gamepadSupported) return res.status(409).json({ error: 'The robot firmware has not reported PS4 support.' });
  if (source === 'device' && (!current.lastSeen || Date.now() - Date.parse(current.lastSeen) > 15000)) return res.status(409).json({ error: 'ESP32 offline. Command not sent.' });
  if (db.prepare("SELECT id FROM commands WHERE source=? AND status IN ('pending','dispatched')").get(source)) return res.status(409).json({ error: 'Wait for the previous command to complete' });
  const result = db.prepare('INSERT INTO commands(timestamp,updated_at,source,user_id,type,payload,status,message) VALUES(?,?,?,?,?,?,?,?)').run(now(), now(), source, req.user.id, type, JSON.stringify(payload), 'pending', 'Waiting for execution');
  log(source, 'info', 'Command queued', `${req.user.username} · ${type}`);
  res.status(202).json({ id: Number(result.lastInsertRowid), status: 'pending' });
});
app.get('/api/reports', user, (req, res) => {
  const f = filters(req);
  const metrics = Object.keys(METRICS).map(metric => ({ metric, ...history({ ...f, metric }) }));
  const cycles = db.prepare('SELECT category,status,disposition,COUNT(*) count,AVG(duration) duration FROM cycles WHERE source=? AND timestamp>=? AND timestamp<=? GROUP BY category,status,disposition').all(f.source, f.since, f.until);
  res.json({ ...f, generated: now(), metrics, cycles });
});
app.get('/api/export', user, (req, res) => {
  const f = filters(req);
  const rows = db.prepare('SELECT device_id,sensor_id,value,unit,timestamp,source FROM measurements WHERE source=? AND sensor_id=? AND timestamp>=? AND timestamp<=? ORDER BY timestamp').all(f.source, f.metric, f.since, f.until);
  const keys = ['device_id', 'sensor_id', 'value', 'unit', 'timestamp', 'source'];
  res.setHeader('Content-Disposition', `attachment; filename="clara-${f.metric}-${f.days}hari.csv"`);
  res.type('text/csv').send('\uFEFF' + [keys.join(','), ...rows.map(r => keys.map(k => csvCell(r[k])).join(','))].join('\r\n'));
});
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
app.post('/api/import/preview', user, admin, upload.single('file'), async (req, res) => {
  if (!req.file || !req.file.originalname.toLowerCase().endsWith('.xlsx')) return res.status(400).json({ error: 'Upload an .xlsx file, up to 2 MB' });
  const book = new ExcelJS.Workbook();
  try { await book.xlsx.load(req.file.buffer); } catch { return res.status(400).json({ error: 'Unable to read this Excel file' }); }
  const sheet = book.getWorksheet('Pengukuran');
  if (!sheet || columns.some((key, i) => sheet.getRow(1).getCell(i + 1).value !== key)) return res.status(400).json({ error: 'Use the sheet and columns from the CLARA template' });
  if (sheet.rowCount > 5001) return res.status(400).json({ error: 'Maximum 5,000 rows per import' });
  const rows = []; const errors = []; let duplicates = 0; const seen = new Set();
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const record = Object.fromEntries(columns.map((key, i) => [key, row.getCell(i + 1).value]));
    if (record.timestamp instanceof Date) record.timestamp = record.timestamp.toISOString();
    const issues = validateMeasurement(record);
    if (issues.length) { errors.push({ row: number, errors: issues }); return; }
    record.timestamp = new Date(record.timestamp).toISOString();
    const key = `${record.device_id}|${record.sensor_id}|${record.timestamp}`;
    if (seen.has(key) || db.prepare("SELECT id FROM measurements WHERE device_id=? AND sensor_id=? AND timestamp=? AND source='import'").get(record.device_id, record.sensor_id, record.timestamp)) duplicates++;
    else { rows.push(record); seen.add(key); }
  });
  const token = randomBytes(16).toString('hex');
  for (const [key, p] of previews) if (p.expires < Date.now()) previews.delete(key);
  previews.set(token, { userId: req.user.id, rows, errors, expires: Date.now() + 600000 });
  res.json({ token, valid: rows.length, duplicates, invalid: errors.length, errors: errors.slice(0, 30), sample: rows.slice(0, 5) });
});
app.post('/api/import/commit', user, admin, (req, res) => {
  const preview = previews.get(req.body.token);
  if (!preview || preview.userId !== req.user.id || preview.expires < Date.now()) return res.status(400).json({ error: 'Preview expired. Upload the file again.' });
  if (preview.errors.length || !preview.rows.length) return res.status(400).json({ error: 'Correct all invalid rows before importing' });
  let inserted = 0;
  db.exec('BEGIN');
  try { for (const row of preview.rows) inserted += Number(put.run(row.device_id, row.sensor_id, row.value, row.unit, row.timestamp, 'import').changes); db.exec('COMMIT'); }
  catch (error) { db.exec('ROLLBACK'); throw error; }
  previews.delete(req.body.token);
  log('import', 'info', 'Historical data imported', `${inserted} rows by ${req.user.username}`);
  res.json({ inserted, skipped: preview.rows.length - inserted });
});

// Kontrak HTTP untuk firmware ESP32. Tidak mengasumsikan sensor atau posisi aktual tersedia.
app.post('/api/device/telemetry', device, (req, res) => {
  const { device_id = 'CLARA-ESP32', timestamp = now(), measurements, state } = req.body;
  if (!measurements || typeof measurements !== 'object' || Array.isArray(measurements) || !Object.keys(measurements).length) return res.status(400).json({ error: 'measurements wajib diisi' });
  const rows = Object.entries(measurements).map(([sensor_id, value]) => ({ device_id, sensor_id, value, unit: METRICS[sensor_id]?.unit, timestamp }));
  const issues = rows.flatMap(r => validateMeasurement(r));
  if (Math.abs(Date.now() - Date.parse(timestamp)) > 60000) issues.push('Telemetri live harus berada dalam 60 detik dari waktu server');
  if (state && (typeof state !== 'object' || Array.isArray(state))) issues.push('state harus berupa object');
   if (state?.mode !== undefined && !['auto', 'manual', 'gamepad'].includes(state.mode)) issues.push('state.mode tidak valid');
  if (state?.running !== undefined && typeof state.running !== 'boolean') issues.push('state.running harus boolean');
  if (state?.phase !== undefined && (typeof state.phase !== 'string' || state.phase.length > 80)) issues.push('state.phase tidak valid');
  if (state?.category !== undefined && ![...BOX_COLORS, null].includes(state.category)) issues.push('state.category tidak valid');
  if (state?.angles !== undefined && (!Array.isArray(state.angles) || state.angles.length !== 6 || state.angles.some(v => v !== null && (!Number.isFinite(v) || v < 0 || v > 180)))) issues.push('state.angles harus berisi enam sudut perintah atau null');
  const links = req.body.links;
  if (links !== undefined && (!links || typeof links !== 'object' || Array.isArray(links))) issues.push('links must be an object');
  if (links && typeof links === 'object') for (const key of ['sensorStation', 'espNow', 'ps4', 'gamepadSupported']) if (links[key] !== undefined && typeof links[key] !== 'boolean') issues.push(`links.${key} must be boolean`);
  if (issues.length) return res.status(400).json({ error: issues.join('; ') });
  db.exec('BEGIN');
  try { for (const r of rows) put.run(r.device_id, r.sensor_id, r.value, r.unit, new Date(r.timestamp).toISOString(), 'device'); db.exec('COMMIT'); }
  catch (error) { db.exec('ROLLBACK'); throw error; }
  if (state) for (const key of ['mode', 'running', 'phase', 'category', 'angles']) if (state[key] !== undefined) states.device[key] = state[key];
  const wasOffline = !states.device.lastSeen || Date.now() - Date.parse(states.device.lastSeen) > 15000;
  states.device.lastSeen = now();
  // Omitted link fields are unknown, rather than retaining a stale connected state.
  Object.assign(deviceLinks, { sensorStation: links?.sensorStation ?? null, espNow: links?.espNow ?? null, ps4: links?.ps4 ?? null, gamepadSupported: links?.gamepadSupported === true, updatedAt: now() });
  if (wasOffline) log('device', 'success', 'ESP32 connected', device_id);
  res.json({ ok: true, serverTime: now() });
});
app.get('/api/device/commands', device, (req, res) => {
  // Kirim ulang perintah dispatched sampai ACK; firmware wajib deduplikasi berdasarkan id.
  const rows = db.prepare("SELECT id,type,payload,timestamp FROM commands WHERE source='device' AND status IN ('pending','dispatched') ORDER BY id LIMIT 5").all();
  for (const row of rows) db.prepare("UPDATE commands SET status='dispatched',updated_at=?,message='Dikirim ke ESP32; menunggu ACK' WHERE id=? AND status='pending'").run(now(), row.id);
  res.json(rows.map(row => ({ ...row, payload: JSON.parse(row.payload) })));
});
app.post('/api/device/commands/:id/ack', device, (req, res) => {
  const { status, message = '' } = req.body;
  if (!['completed', 'failed'].includes(status) || typeof message !== 'string' || message.length > 500) return res.status(400).json({ error: 'ACK tidak valid' });
  const existing = db.prepare("SELECT * FROM commands WHERE id=? AND source='device'").get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Perintah tidak ditemukan' });
  if (existing.status === status) return res.json({ ok: true, duplicate: true });
  if (!['pending', 'dispatched'].includes(existing.status)) return res.status(409).json({ error: 'Perintah sudah final atau kedaluwarsa' });
  db.prepare('UPDATE commands SET status=?,updated_at=?,message=? WHERE id=?').run(status, now(), message, existing.id);
  log('device', status === 'completed' ? 'success' : 'warning', 'ESP32 command result', `${existing.type}: ${message || status}`);
  res.json({ ok: true });
});
app.post('/api/device/cycles', device, (req, res) => {
  const { category, duration, status, disposition = 'sorted' } = req.body;
  if (!BOX_COLORS.includes(category) || !['completed', 'failed'].includes(status) || !Number.isFinite(duration) || duration < 0 || duration > 3600) return res.status(400).json({ error: 'Data siklus tidak valid' });
  if (!['sorted', 'rejected'].includes(disposition)) return res.status(400).json({ error: 'Invalid cycle disposition' });
  db.prepare('INSERT INTO cycles(timestamp,source,category,duration,status,disposition) VALUES(?,?,?,?,?,?)').run(now(), 'device', category, duration, status, disposition);
  log('device', status === 'completed' ? 'success' : 'warning', status === 'completed' ? 'Cycle completed' : 'Cycle failed', category);
  res.status(201).json({ ok: true });
});

let lastTick = Date.now();
let offlineReported = false;
function tick() {
  if (states.device.lastSeen && Date.now() - Date.parse(states.device.lastSeen) > 15000 && !offlineReported) {
    log('device', 'warning', 'ESP32 disconnected', 'No telemetry received for more than 15 seconds.');
    offlineReported = true;
  }
  if (states.device.lastSeen && Date.now() - Date.parse(states.device.lastSeen) <= 15000) offlineReported = false;
  const timestamp = now(); const elapsed = (Date.now() - lastTick) / 3600000; lastTick = Date.now();
  const pending = db.prepare("SELECT * FROM commands WHERE source='simulator' AND status='pending'").all();
  const s = states.simulator;
  for (const command of pending) {
    const p = JSON.parse(command.payload);
    if (command.type === 'start') { s.running = true; s.step = 0; s.cycleStart = Date.now(); }
    if (command.type === 'stop') {
      if (s.running && s.step > 0) db.prepare('INSERT INTO cycles(timestamp,source,category,duration,status) VALUES(?,?,?,?,?)').run(timestamp, 'simulator', s.category || 'Tidak dikenal', (Date.now() - s.cycleStart) / 1000, 'failed');
      s.running = false; s.step = 0; s.phase = 'Siap';
    }
    if (command.type === 'mode') s.mode = p.mode;
    if (command.type === 'servo') s.angles[p.channel / 2] = p.angle;
    const message = command.type === 'diagnostic' ? `Channel ${p.channel} test simulated; not a physical servo inspection` : 'Executed by simulator';
    db.prepare("UPDATE commands SET status='completed',updated_at=?,message=? WHERE id=?").run(timestamp, message, command.id);
    log('simulator', 'success', command.type === 'diagnostic' ? 'Simulated test completed' : 'Command completed', message);
  }
  if (s.running) {
    s.step = (s.step + 1) % 8; s.phase = PHASES[s.step];
    if (s.step === 1) { s.cycleStart = Date.now(); s.category = null; }
    if (s.step === 2) {
      s.category = nextBox || ACCEPTED_COLORS[Math.floor(Math.random() * ACCEPTED_COLORS.length)];
      nextBox = null;
      if (!ACCEPTED_COLORS.includes(s.category) && sortingPlan.unknownPolicy === 'hold') {
        s.running = false; s.phase = 'Awaiting removal';
        log('simulator', 'warning', 'Unknown box at pickup', `${s.category}: remove the box before restarting. No pickup was performed.`);
      }
    }
    if (s.step === 0) {
      const duration = (Date.now() - s.cycleStart) / 1000;
      const disposition = ACCEPTED_COLORS.includes(s.category) ? 'sorted' : 'rejected';
      db.prepare('INSERT INTO cycles(timestamp,source,category,duration,status,disposition) VALUES(?,?,?,?,?,?)').run(timestamp, 'simulator', s.category, duration, 'completed', disposition);
      log('simulator', 'success', disposition === 'rejected' ? 'Box moved to reject tray' : 'Sorting cycle completed', `${s.category} · ${duration.toFixed(1)} sec`);
    }
    const target = !ACCEPTED_COLORS.includes(s.category) ? 170 : s.category === 'Merah' ? 35 : s.category === 'Kuning' ? 90 : 145;
    if (s.running) s.angles = [[90,90,90,90,90,30],[90,80,105,90,90,30],[90,80,105,90,90,30],[90,65,120,90,105,70],[90,85,95,90,85,70],[target,85,95,90,85,70],[target,70,110,90,100,30],[90,90,90,90,90,30]][s.step];
  }
  const voltage = 5.04 + (Math.random() - .5) * .06 - (s.running ? .08 : 0);
  const current = (s.running ? .8 + Math.sin(s.step * Math.PI / 7) * 1.8 : .24) + Math.random() * .12;
  const power = voltage * current;
  if (source === 'simulator') energy += power * elapsed;
  const values = { voltage, current, power, energy, grip_force: s.running && s.step >= 3 && s.step <= 5 ? 2.3 + Math.random() * .25 : 0, presence: (s.running && s.step >= 1 && s.step <= 3) || s.phase === 'Awaiting removal' ? 1 : 0, red: ['Merah','Kuning'].includes(s.category) ? 235 : s.category === 'Hitam' ? 8 : 42, green: ['Hijau','Kuning'].includes(s.category) ? 224 : s.category === 'Hitam' ? 8 : 48, blue: s.category === 'Biru' ? 242 : s.category === 'Hitam' ? 8 : 37 };
  if (source === 'simulator') {
    db.exec('BEGIN');
    try { for (const [key, value] of Object.entries(values)) put.run('CLARA-SIM', key, Number(value.toFixed(4)), METRICS[key].unit, timestamp, 'simulator'); db.exec('COMMIT'); } catch(error) { db.exec('ROLLBACK'); throw error; }
    s.lastSeen = timestamp;
  }
  const expired = db.prepare("SELECT * FROM commands WHERE status IN ('pending','dispatched') AND source='device' AND timestamp<?").all(new Date(Date.now() - 30000).toISOString());
  for (const command of expired) {
    db.prepare("UPDATE commands SET status='failed',updated_at=?,message='Timeout: tidak ada ACK dalam 30 detik' WHERE id=?").run(timestamp, command.id);
    log('device', 'warning', 'Command timed out', `#${command.id} · ${command.type}`);
  }
}
// Proses otomatis tidak dilanjutkan setelah restart server.
db.prepare("UPDATE commands SET status='failed',message='Server dimulai ulang sebelum konfirmasi',updated_at=? WHERE status IN ('pending','dispatched')").run(now());
log('simulator', 'info', 'CLARA ready', 'Simulation is stored separately from hardware and imported data.');
tick();
const timer = setInterval(tick, 2000);
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan' }));
if (existsSync(path.join(root, 'dist'))) {
  app.use(express.static(path.join(root, 'dist')));
  app.get('/{*splat}', (req, res) => res.sendFile(path.join(root, 'dist/index.html')));
}
app.use((error, req, res, next) => {
  console.error(error.message);
  res.status(error.status || (error instanceof multer.MulterError ? 400 : 500)).json({ error: error.status ? error.message : error instanceof multer.MulterError ? 'File terlalu besar atau unggahan tidak valid' : 'Terjadi kesalahan pada server' });
});
const server = app.listen(Number(process.env.PORT || 3001), process.env.HOST || '127.0.0.1', () => console.log(`CLARA API: http://${process.env.HOST || '127.0.0.1'}:${process.env.PORT || 3001}`));
function shutdown() { clearInterval(timer); server.close(() => { db.close(); process.exit(0); }); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
