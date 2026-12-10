// ── Tes integrasi CLARA (Postgres) ──────────────────────────────────────────
// Setiap run membuat DATABASE SEMENTARA sendiri (clara_test_<random>), menjalankan
// migrasi di dalamnya, lalu MENGHAPUSNYA di akhir. Database `clara` tidak
// disentuh, jadi tes tidak pernah merusak data pengguna.
//
// Butuh tiga URL di environment (lihat deploy/db/README.md):
//   TEST_ADMIN_URL  role yang boleh CREATE/DROP DATABASE  (clara_test)
//   MIGRATION_URL   role pemilik schema                   (clara_owner)
//   (URL aplikasi dibentuk otomatis dari migrasi + role clara_app)
//
// Kalau TEST_ADMIN_URL tidak ada, tes akan DILEWATI dengan pesan jelas —
// bukan gagal, supaya `npm test` di mesin tanpa Postgres tetap masuk akal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import ExcelJS from 'exceljs';
import pg from 'pg';
import { validateMeasurement, validateCommand, csvCell } from '../server/domain.mjs';

const TEST_ADMIN_URL = process.env.TEST_ADMIN_URL || '';
const MIGRATION_URL = process.env.MIGRATION_URL || '';
const APP_USER = process.env.APP_USER || 'clara_app';
const APP_PASS = process.env.APP_PASS || '';

const skip = !TEST_ADMIN_URL || !MIGRATION_URL
  ? 'TEST_ADMIN_URL / MIGRATION_URL belum diisi — tes Postgres dilewati'
  : false;

const dbName = `clara_test_${randomBytes(4).toString('hex')}`;
const withDb = (url, db) => url.replace(/\/[^/?]+(\?|$)/, `/${db}$1`);

let child; let adminCookie; let viewerCookie; let adminPool;
const base = 'http://127.0.0.1:3199/api';
const deviceHeaders = { Authorization: 'Bearer test-device-token' };

async function request(url, { cookie = adminCookie, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(base + url, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('json') ? await response.json() : await response.arrayBuffer();
  return { status: response.status, response, data };
}

/** Jalankan migrate.mjs terhadap database sementara. */
function runMigrations() {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['server/db/migrate.mjs'], {
      env: { ...process.env, MIGRATION_DATABASE_URL: withDb(MIGRATION_URL, dbName) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    proc.stdout.on('data', c => { out += c; });
    proc.stderr.on('data', c => { out += c; });
    proc.once('exit', code => (code === 0 ? resolve(out) : reject(new Error(`migrate gagal (${code}): ${out}`))));
    proc.once('error', reject);
  });
}

/** Siapkan schema public pada database BARU (init/01-roles.sh hanya jalan sekali). */
function runBootstrap() {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['server/db/bootstrap.mjs'], {
      env: {
        ...process.env,
        BOOTSTRAP_DATABASE_URL: withDb(TEST_ADMIN_URL, dbName),
        OWNER_USER: process.env.OWNER_USER || 'clara_owner',
        APP_USER: APP_USER,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    proc.stdout.on('data', c => { out += c; });
    proc.stderr.on('data', c => { out += c; });
    proc.once('exit', code => (code === 0 ? resolve(out) : reject(new Error(`bootstrap gagal (${code}): ${out}`))));
    proc.once('error', reject);
  });
}

before(async () => {
  if (skip) return;

  // 1. Buat database sementara
  adminPool = new pg.Client({ connectionString: TEST_ADMIN_URL });
  await adminPool.connect();
  await adminPool.query(`CREATE DATABASE ${dbName}`);

  // 2. Siapkan schema public (init/01-roles.sh hanya jalan untuk database `clara`)
  await runBootstrap();

  // 3. Migrasi di dalamnya
  await runMigrations();

  // 4. Jalankan server terhadap database itu
  const appUrl = withDb(
    MIGRATION_URL.replace(/\/\/[^:]+:[^@]+@/, `//${APP_USER}:${encodeURIComponent(APP_PASS)}@`),
    dbName
  );
  child = spawn(process.execPath, ['server/index.mjs'], {
    env: {
      ...process.env,
      PORT: '3199', HOST: '127.0.0.1',
      DATABASE_URL: appUrl,
      DEVICE_TOKEN: 'test-device-token',
      ADMIN_PASSWORD: 'TestAdmin!',
      VIEWER_PASSWORD: 'TestViewer!',
      DATA_DIR: '/tmp/clara-test-data',
      // KOSONGKAN dengan sengaja. Tanpa ini, `import 'dotenv/config'` di
      // server/index.mjs memuat MQTT_PASSWORD dari .env, server uji ikut
      // menyambung ke broker sungguhan, dan perintah ditandai transport 'mqtt'
      // sehingga jalur HTTP yang diuji di sini tidak pernah dipakai.
      // dotenv tidak menimpa variabel yang sudah ada, jadi string kosong
      // sudah cukup untuk mematikan MQTT di proses uji.
      MQTT_PASSWORD: '',
      MQTT_URL: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timeout')), 20000);
    child.stdout.on('data', chunk => {
      if (chunk.toString().includes('CLARA API')) { clearTimeout(timer); resolve(); }
    });
    child.stderr.on('data', c => process.stderr.write(`[server] ${c}`));
    child.once('error', reject);
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited ${code}`)); });
  });

  for (const [username, password] of [['admin', 'TestAdmin!'], ['pengamat', 'TestViewer!']]) {
    const login = await request('/login', { method: 'POST', body: { username, password } });
    assert.equal(login.status, 200);
    const cookie = login.response.headers.get('set-cookie').split(';')[0];
    if (username === 'admin') adminCookie = cookie; else viewerCookie = cookie;
  }
});

after(async () => {
  if (child && child.exitCode === null) {
    await new Promise(resolve => { child.once('exit', resolve); child.kill(); });
  }
  if (adminPool) {
    try {
      await adminPool.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      console.log(`[test] database sementara ${dbName} dihapus`);
    } catch (err) {
      console.error(`[test] gagal menghapus ${dbName}: ${err.message}`);
    }
    await adminPool.end().catch(() => {});
  }
});

test('monitoring memerlukan login dan pengamat tidak dapat mengontrol atau mengimpor', { skip }, async () => {
  assert.equal((await request('/dashboard', { cookie: '' })).status, 401);
  assert.equal((await request('/dashboard', { cookie: viewerCookie })).status, 200);
  assert.equal((await request('/commands', { cookie: viewerCookie, method: 'POST', body: { type: 'start' } })).status, 403);
  assert.equal((await request('/source', { cookie: viewerCookie, method: 'POST', body: { source: 'device' } })).status, 403);
  assert.equal((await request('/import/commit', { cookie: viewerCookie, method: 'POST', body: { token: 'fake' } })).status, 403);
});

test('kontrol simulator dieksekusi dan hasilnya tercatat', { skip }, async () => {
  const command = await request('/commands', { method: 'POST', body: { type: 'start' } });
  assert.equal(command.status, 202);
  // id harus NUMBER, bukan string: pg mengembalikan BIGINT sebagai string kalau
  // parser di pool.mjs tidak dipasang, dan frontend membandingkan id sebagai angka.
  assert.equal(typeof command.data.id, 'number');
  await new Promise(resolve => setTimeout(resolve, 2200));
  const dashboard = (await request('/dashboard')).data;
  assert.equal(dashboard.state.running, true);
  assert.equal(dashboard.commands.find(c => c.id === command.data.id).status, 'completed');
  assert.equal((await request('/commands', { method: 'POST', body: { type: 'servo', payload: { channel: 0, angle: 45 } } })).status, 400);
  assert.equal((await request('/source', { method: 'POST', body: { source: 'device' } })).status, 409);
  assert.equal((await request('/commands', { method: 'POST', body: { type: 'stop' } })).status, 202);
  await new Promise(resolve => setTimeout(resolve, 2200));
  assert.equal((await request('/dashboard')).data.state.running, false);
});

test('Excel: template valid, pratinjau, transaksi impor, deduplikasi, dan statistik terpisah', { skip }, async () => {
  const template = await request('/import/template');
  assert.equal(template.status, 200);
  const book = new ExcelJS.Workbook(); await book.xlsx.load(template.data);
  const sheet = book.getWorksheet('Pengukuran');
  assert.equal(sheet.getCell('A1').value, 'device_id');
  const timestamp = new Date(Date.now() - 10000).toISOString();
  sheet.addRow(['TEST-01', 'power', 10, 'W', timestamp]);
  sheet.addRow(['TEST-01', 'power', 10, 'W', timestamp]);
  sheet.addRow(['TEST-01', 'power', 20, 'W', new Date(Date.now() - 5000).toISOString()]);
  const buffer = await book.xlsx.writeBuffer();
  async function preview() {
    const body = new FormData();
    body.append('file', new Blob([buffer]), 'valid.xlsx');
    return request('/import/preview', { method: 'POST', body });
  }
  const p = await preview();
  assert.equal(p.status, 200);
  assert.equal(p.data.valid, 2); assert.equal(p.data.duplicates, 1); assert.equal(p.data.invalid, 0);
  const commit = await request('/import/commit', { method: 'POST', body: { token: p.data.token } });
  assert.equal(commit.data.inserted, 2);
  assert.equal((await request('/import/commit', { method: 'POST', body: { token: p.data.token } })).status, 400);
  const second = await preview();
  assert.equal(second.data.valid, 0); assert.equal(second.data.duplicates, 3);
  const history = await request('/history?metric=power&source=import&days=1');
  assert.equal(history.data.stats.count, 2);
  assert.equal(history.data.stats.average, 15);
  assert.equal(history.data.stats.minimum, 10);
  assert.equal(history.data.stats.maximum, 20);
  assert.equal((await request('/history?metric=power&source=device&days=1')).data.stats.count, 0);
  const csv = await request('/export?metric=power&source=import&days=1');
  assert.match(Buffer.from(csv.data).toString(), /"TEST-01","power","10","W"/);
  const report = await request('/reports?source=import&days=30');
  assert.equal(report.data.metrics.find(m => m.metric === 'power').stats.count, 2);
  sheet.addRow(['TEST-01', 'power', 'bukan angka', 'A', 'invalid']);
  const badBody = new FormData();
  badBody.append('file', new Blob([await book.xlsx.writeBuffer()]), 'bad.xlsx');
  const bad = await request('/import/preview', { method: 'POST', body: badBody });
  assert.equal(bad.data.invalid, 1);
  assert.equal((await request('/import/commit', { method: 'POST', body: { token: bad.data.token } })).status, 400);
});

test('integrasi ESP32: token, telemetri, offline, pengiriman ulang dan ACK idempoten', { skip }, async () => {
  assert.equal((await request('/source', { method: 'POST', body: { source: 'device' } })).status, 200);
  assert.equal((await request('/commands', { method: 'POST', body: { type: 'stop' } })).status, 409);
  const telemetry = { device_id: 'CLARA-ESP32', measurements: { voltage: 5, current: 1.2, power: 6 }, state: { mode: 'manual', running: false, phase: 'Siap', angles: [90,90,90,90,90,90] } };
  assert.equal((await request('/device/telemetry', { method: 'POST', body: telemetry, cookie: '' })).status, 401);
  assert.equal((await request('/device/telemetry', { method: 'POST', body: telemetry, cookie: '', headers: deviceHeaders })).status, 200);
  const dashboard = (await request('/dashboard')).data;
  assert.equal(dashboard.source, 'device');
  assert.equal(dashboard.online, true);
  assert.equal(dashboard.latest.power.value, 6);
  assert.equal(dashboard.latest.grip_force, null);
  const command = await request('/commands', { method: 'POST', body: { type: 'servo', payload: { channel: 0, angle: 45 } } });
  assert.equal(command.status, 202);
  const first = await request('/device/commands', { cookie: '', headers: deviceHeaders });
  const retry = await request('/device/commands', { cookie: '', headers: deviceHeaders });
  assert.equal(first.data[0].id, command.data.id);
  assert.equal(retry.data[0].id, first.data[0].id);
  const ack = () => request(`/device/commands/${command.data.id}/ack`, { method: 'POST', cookie: '', headers: deviceHeaders, body: { status: 'completed', message: 'Servo selesai' } });
  assert.equal((await ack()).status, 200);
  assert.equal((await ack()).data.duplicate, true);
  assert.equal((await request('/device/commands', { cookie: '', headers: deviceHeaders })).data.length, 0);
  assert.equal((await request('/device/telemetry', { method: 'POST', body: { ...telemetry, state: { angles: [90] } }, headers: deviceHeaders })).status, 400);
  const malformed = await request('/device/telemetry', { method: 'POST', body: { measurements: { power: -5 } }, headers: deviceHeaders });
  assert.equal(malformed.status, 400);
});

// Regresi: dua bug yang muncul saat menghubungkan jembatan perintah.
//
// Bug 1 — status retained dikirim ulang broker setiap backend restart. Kalau
//   `lastSeen` diisi jam server, perangkat yang sudah mati berjam-jam tampil
//   "online" lagi setiap restart. Dashboard berbohong justru saat paling
//   dibutuhkan.
// Bug 2 — `running: true` yang tertinggal di status retained mengunci
//   /api/source dan /api/sorting-plan selamanya (409 terus) tanpa jalan keluar
//   dari UI, karena perangkat yang mati tidak mungkin sedang berlari.
test('status basi tidak membuat perangkat online dan tidak mengunci ganti source', { skip, timeout: 30000 }, async () => {
  assert.equal((await request('/source', { method: 'POST', body: { source: 'device' } })).status, 200);
  const telemetry = {
    device_id: 'CLARA-ESP32',
    measurements: { power: 5 },
    state: { mode: 'auto', running: true, phase: 'Memilah', angles: [90, 90, 90, 90, 90, 90] },
  };
  assert.equal((await request('/device/telemetry', { method: 'POST', body: telemetry, headers: deviceHeaders })).status, 200);
  assert.equal((await request('/dashboard')).data.online, true);

  // Ganti source saat perangkat ONLINE dan running harus tetap ditolak.
  assert.equal((await request('/source', { method: 'POST', body: { source: 'simulator' } })).status, 409);

  // Tunggu sampai jendela online (15 s) lewat — perangkat dianggap mati
  // walaupun state terakhirnya masih running: true.
  await new Promise(resolve => setTimeout(resolve, 16000));
  const dash = (await request('/dashboard')).data;
  assert.equal(dash.online, false, 'perangkat harus terbaca offline setelah 15 detik tanpa kabar');
  assert.equal(dash.state.running, true, 'state mentah masih menyimpan running true');

  // Inilah perbaikannya: status basi tidak boleh mengunci UI.
  assert.equal((await request('/source', { method: 'POST', body: { source: 'simulator' } })).status, 200,
    'status basi tidak boleh mengunci ganti source');

  // Kembalikan ke kondisi device agar tes berikutnya konsisten.
  assert.equal((await request('/source', { method: 'POST', body: { source: 'device' } })).status, 200);
});

test('validasi domain menolak nilai tidak valid dan CSV mencegah formula injection', { skip }, () => {
  assert.ok(validateMeasurement({ device_id: 'x', sensor_id: 'presence', value: .5, unit: 'bool', timestamp: new Date().toISOString() }).length);
  assert.ok(validateMeasurement({ device_id: 'x', sensor_id: 'power', value: 1, unit: 'W', timestamp: '2026-11-22 12:00:00' }).length);
  assert.ok(validateCommand('servo', { channel: 1, angle: 90 }, { mode: 'manual', running: false }));
  assert.equal(csvCell('=SUM(1,2)'), '"\'=SUM(1,2)"');
  assert.equal(csvCell('text"quote'), '"text""quote"');
});

test('three modes, sorting plan permissions, unknown hold and reject behavior', { skip, timeout: 65000 }, async () => {
  await request('/source', { method: 'POST', body: { source: 'simulator' } });
  const waitTick = () => new Promise(resolve => setTimeout(resolve, 2200));
  const command = (type, payload = {}) => request('/commands', { method: 'POST', body: { type, payload } });
  const plan = { blue: 'Upper left', red: 'Upper right', yellow: 'Lower right', unknownPolicy: 'hold' };
  assert.equal((await request('/sorting-plan', { cookie: viewerCookie, method: 'POST', body: plan })).status, 403);
  assert.equal((await request('/simulation/box', { cookie: viewerCookie, method: 'POST', body: { category: 'Hitam' } })).status, 403);
  assert.equal((await request('/sorting-plan', { method: 'POST', body: { ...plan, unknownPolicy: 'loop' } })).status, 400);
  assert.equal((await request('/sorting-plan', { method: 'POST', body: plan })).status, 200);
  assert.deepEqual((await request('/sorting-plan')).data, plan);
  assert.equal((await command('mode', { mode: 'gamepad' })).status, 202);
  await waitTick();
  assert.equal((await request('/dashboard')).data.state.mode, 'gamepad');
  assert.equal((await command('servo', { channel: 0, angle: 70 })).status, 400);
  assert.equal((await command('start')).status, 400);
  await command('mode', { mode: 'manual' }); await waitTick();
  assert.equal((await command('servo', { channel: 0, angle: 181 })).status, 400);
  assert.equal((await command('servo', { channel: 0, angle: 67 })).status, 202); await waitTick();
  assert.equal((await request('/dashboard')).data.state.angles[0], 67);
  await command('mode', { mode: 'auto' }); await waitTick();
  const before = (await request('/cycles?source=simulator')).data.stats.total;
  await request('/simulation/box', { method: 'POST', body: { category: 'Hijau' } });
  await command('start'); await new Promise(resolve => setTimeout(resolve, 4500));
  const held = (await request('/dashboard')).data;
  assert.equal(held.state.running, false);
  assert.equal(held.state.phase, 'Awaiting removal');
  assert.equal(held.state.category, 'Hijau');
  assert.equal(held.latest.presence.value, 1);
  assert.equal((await request('/cycles?source=simulator')).data.stats.total, before);
  await request('/sorting-plan', { method: 'POST', body: { ...plan, unknownPolicy: 'reject' } });
  await request('/simulation/box', { method: 'POST', body: { category: 'Hitam' } });
  await command('start'); await new Promise(resolve => setTimeout(resolve, 17000));
  const rejected = (await request('/cycles?source=simulator&category=Hitam')).data.rows;
  assert.equal(rejected[0].disposition, 'rejected');
  assert.equal(rejected[0].status, 'completed');
  await command('stop'); await waitTick();
  assert.equal((await request('/cycles?category=Kuning')).status, 200);
});

test('hardware links are explicit, PS4 needs firmware support and yellow is accepted', { skip }, async () => {
  await request('/source', { method: 'POST', body: { source: 'device' } });
  const telemetry = { measurements: { power: 5 }, state: { mode: 'manual', running: false, category: 'Kuning' } };
  await request('/device/telemetry', { method: 'POST', body: telemetry, headers: deviceHeaders });
  assert.equal((await request('/commands', { method: 'POST', body: { type: 'mode', payload: { mode: 'gamepad' } } })).status, 409);
  assert.equal((await request('/device/telemetry', { method: 'POST', body: { ...telemetry, links: { ps4: 'true' } }, headers: deviceHeaders })).status, 400);
  await request('/device/telemetry', { method: 'POST', body: { ...telemetry, links: { ps4: true, sensorStation: true, espNow: true, gamepadSupported: true } }, headers: deviceHeaders });
  const d = (await request('/dashboard')).data;
  assert.equal(d.links.ps4, true);
  assert.equal(d.state.category, 'Kuning');
  const c = await request('/commands', { method: 'POST', body: { type: 'mode', payload: { mode: 'gamepad' } } });
  assert.equal(c.status, 202);
  await request(`/device/commands/${c.data.id}/ack`, { method: 'POST', headers: deviceHeaders, body: { status: 'completed' } });
  await request('/device/telemetry', { method: 'POST', body: { ...telemetry, state: { mode: 'gamepad' } }, headers: deviceHeaders });
  const reset = (await request('/dashboard')).data;
  assert.equal(reset.links.ps4, null);
  assert.equal(reset.links.gamepadSupported, false);
  assert.equal(reset.state.mode, 'gamepad');
  assert.equal((await request('/device/cycles', { method: 'POST', headers: deviceHeaders, body: { category: 'Kuning', duration: 12, status: 'completed' } })).status, 201);
  assert.equal((await request('/simulation/box', { method: 'POST', body: { category: 'Biru' } })).status, 409);
});

test('akun, riwayat siklus, dan notifikasi menggunakan sesi pengguna', { skip }, async () => {
  assert.equal((await request('/account')).status, 200);
  assert.equal((await request('/account', { method: 'POST', body: { display_name: 'Operator CLARA' } })).status, 200);
  assert.equal((await request('/account')).data.display_name, 'Operator CLARA');
  assert.equal((await request('/account', { method: 'POST', body: { display_name: 'Operator', new_password: 'short' } })).status, 400);
  assert.equal((await request('/account', { method: 'POST', body: { display_name: 'Operator', current_password: 'wrong', new_password: 'NewPassword123' } })).status, 400);
  const cycles = await request('/cycles?source=simulator&days=1');
  assert.equal(cycles.status, 200);
  assert.ok(cycles.data.stats.total >= 1);
  assert.equal((await request('/cycles?status=invalid')).status, 400);
  assert.equal((await request('/notifications')).status, 200);
  assert.equal((await request('/notifications/read', { method: 'POST', body: { all: true } })).status, 200);
  assert.equal((await request('/notifications')).data.unread, 0);
  // Rate limit login tersimpan di database (bukan Map di memori).
  assert.equal((await request('/login', { method: 'POST', cookie: '', body: { username: 'admin', password: 'salah' } })).status, 401);
  assert.equal((await request('/account', { method: 'POST', body: { display_name: 'Operator', current_password: 'TestAdmin!', new_password: 'NewPassword123' } })).data.relogin, true);
  assert.equal((await request('/account')).status, 401);
  assert.equal((await request('/account', { cookie: viewerCookie })).status, 200);
});
