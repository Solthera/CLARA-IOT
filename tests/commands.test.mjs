// ── Tes jembatan perintah (tanpa DB, tanpa broker) ──────────────────────────
// Yang diuji adalah bagian yang mudah salah dan mahal akibatnya:
//   1. dispatch() jujur soal apakah perintah benar-benar keluar
//   2. ACK tidak bisa mengubah perintah yang sudah final
//   3. ACK ganda (perangkat kirim ulang) tidak dianggap error
//   4. status dari perangkat divalidasi sebelum masuk dashboard
//
// DB dan broker diganti objek palsu: tes ini harus bisa jalan tanpa
// docker compose hidup.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createCommandBridge, validateStatus, TOPICS } from '../server/mqtt/commands.mjs';

// ── Tiruan ──────────────────────────────────────────────────────────────────
function buatPool({ command = null } = {}) {
  const updates = [];
  return {
    updates,
    async query(text, params) {
      if (/^\s*UPDATE/i.test(text)) {
        updates.push({ text, params });
        return { rows: [], rowCount: 1 };
      }
      // SELECT satu baris (dipakai handleAck lewat helper `one`)
      return { rows: command ? [command] : [], rowCount: command ? 1 : 0 };
    },
  };
}

function buatMqtt({ connected = true } = {}) {
  const terkirim = [];
  return {
    terkirim,
    publish(topic, body, opts) {
      if (!connected) return false;
      terkirim.push({ topic, body, opts });
      return true;
    },
  };
}

const states = () => ({ device: { mode: 'manual', running: false, phase: 'Siap', category: null, angles: [null, null, null, null, null, null], lastSeen: null } });

const baris = (over = {}) => ({
  id: 7, type: 'start', payload: '{"mode":"auto"}', source: 'device',
  status: 'pending', ...over,
});

// ── dispatch ────────────────────────────────────────────────────────────────
describe('dispatch', () => {
  test('broker hidup → publish ke clara/esp2/cmd dan status jadi dispatched', async () => {
    const pool = buatPool();
    const mqtt = buatMqtt();
    const bridge = createCommandBridge({ pool, mqtt, states: states() });

    const hasil = await bridge.dispatch(baris());

    assert.equal(hasil.transport, 'mqtt');
    assert.equal(hasil.published, true);
    assert.equal(mqtt.terkirim.length, 1);
    assert.equal(mqtt.terkirim[0].topic, TOPICS.cmd);
    // Perintah tidak boleh retained: perintah lama yang tertinggal akan
    // dieksekusi saat perangkat baru tersambung.
    assert.equal(mqtt.terkirim[0].opts.retain, false);
    assert.equal(mqtt.terkirim[0].body.id, 7);
    assert.deepEqual(mqtt.terkirim[0].body.payload, { mode: 'auto' });
    assert.match(pool.updates[0].text, /status = 'dispatched'/);
    assert.match(pool.updates[0].text, /transport = 'mqtt'/);
  });

  test('broker mati → TIDAK menandai gagal, jatuh ke jalur HTTP', async () => {
    const pool = buatPool();
    const mqtt = buatMqtt({ connected: false });
    const bridge = createCommandBridge({ pool, mqtt, states: states() });

    const hasil = await bridge.dispatch(baris());

    assert.equal(hasil.published, false);
    assert.equal(hasil.transport, 'http');
    // Status harus TETAP pending: perangkat masih bisa mengambilnya lewat
    // GET /api/device/commands. Menandai failed di sini akan membuang perintah
    // yang sebenarnya masih bisa dikirim.
    assert.ok(!/status = 'failed'/.test(pool.updates[0].text));
    assert.match(pool.updates[0].text, /transport = 'http'/);
  });

  test('publish melempar error → tidak membuat request web crash', async () => {
    const pool = buatPool();
    const mqtt = { publish() { throw new Error('socket hang up'); } };
    const bridge = createCommandBridge({ pool, mqtt, states: states() });

    const hasil = await bridge.dispatch(baris());
    assert.equal(hasil.published, false);
    assert.equal(hasil.transport, 'http');
  });

  test('payload rusak tidak melempar, menjadi objek kosong', async () => {
    const pool = buatPool();
    const mqtt = buatMqtt();
    const bridge = createCommandBridge({ pool, mqtt, states: states() });

    await bridge.dispatch(baris({ payload: '{bukan json' }));
    assert.deepEqual(mqtt.terkirim[0].body.payload, {});
  });
});

// ── handleAck ───────────────────────────────────────────────────────────────
describe('handleAck', () => {
  test('dispatched + ACK completed → status jadi completed', async () => {
    const pool = buatPool({ command: baris({ status: 'dispatched' }) });
    const bridge = createCommandBridge({ pool, mqtt: buatMqtt(), states: states() });

    const hasil = await bridge.handleAck({ id: 7, status: 'completed', message: 'ok' });
    assert.equal(hasil.ok, true);
    assert.match(pool.updates[0].text, /UPDATE commands SET status/);
    assert.equal(pool.updates[0].params[0], 'completed');
  });

  test('ACK ganda tidak dianggap error (perangkat kirim ulang)', async () => {
    const pool = buatPool({ command: baris({ status: 'completed' }) });
    const bridge = createCommandBridge({ pool, mqtt: buatMqtt(), states: states() });

    const hasil = await bridge.handleAck({ id: 7, status: 'completed' });
    assert.equal(hasil.ok, true);
    assert.equal(hasil.duplicate, true);
    assert.equal(pool.updates.length, 0); // tidak menulis apa pun
  });

  test('tidak bisa mengubah perintah yang sudah failed menjadi completed', async () => {
    const pool = buatPool({ command: baris({ status: 'failed' }) });
    const bridge = createCommandBridge({ pool, mqtt: buatMqtt(), states: states() });

    const hasil = await bridge.handleAck({ id: 7, status: 'completed' });
    assert.equal(hasil.ok, false);
    assert.match(hasil.reason, /sudah final/);
    assert.equal(pool.updates.length, 0);
  });

  test('id tidak valid ditolak tanpa menyentuh DB', async () => {
    const pool = buatPool({ command: baris() });
    const bridge = createCommandBridge({ pool, mqtt: buatMqtt(), states: states() });

    for (const id of [undefined, null, 0, -3, 1.5, 'abc']) {
      const hasil = await bridge.handleAck({ id, status: 'completed' });
      assert.equal(hasil.ok, false, `id ${id} seharusnya ditolak`);
    }
    assert.equal(pool.updates.length, 0);
  });

  test('status asing ditolak', async () => {
    const pool = buatPool({ command: baris() });
    const bridge = createCommandBridge({ pool, mqtt: buatMqtt(), states: states() });

    const hasil = await bridge.handleAck({ id: 7, status: 'selesai' });
    assert.equal(hasil.ok, false);
    assert.equal(pool.updates.length, 0);
  });

  test('perintah tidak ada di DB → ok:false, bukan crash', async () => {
    const pool = buatPool({ command: null });
    const bridge = createCommandBridge({ pool, mqtt: buatMqtt(), states: states() });

    const hasil = await bridge.handleAck({ id: 999, status: 'completed' });
    assert.equal(hasil.ok, false);
    assert.match(hasil.reason, /tidak ditemukan/);
  });

  test('message dipotong 500 karakter (payload perangkat tidak tepercaya)', async () => {
    const pool = buatPool({ command: baris({ status: 'dispatched' }) });
    const bridge = createCommandBridge({ pool, mqtt: buatMqtt(), states: states() });

    await bridge.handleAck({ id: 7, status: 'failed', message: 'x'.repeat(2000) });
    assert.equal(pool.updates[0].params[1].length, 500);
  });
});

// ── handleStatus ────────────────────────────────────────────────────────────
describe('handleStatus', () => {
  test('status sah memperbarui state perangkat', async () => {
    const s = states();
    const bridge = createCommandBridge({ pool: buatPool(), mqtt: buatMqtt(), states: s });

    const hasil = await bridge.handleStatus({
      mode: 'auto', running: true, phase: 'Memilah', category: 'Merah',
      angles: [90, 45, 90, 120, 90, 60],
      ts: Date.now(),
    });
    assert.equal(hasil.ok, true);
    assert.equal(s.device.mode, 'auto');
    assert.equal(s.device.running, true);
    assert.equal(s.device.phase, 'Memilah');
    assert.equal(s.device.category, 'Merah');
    assert.deepEqual(s.device.angles, [90, 45, 90, 120, 90, 60]);
    assert.ok(s.device.lastSeen, 'lastSeen harus diisi supaya dashboard tahu online');
  });

  // Ini bug yang pernah lolos: status hampir selalu retained, dan broker
  // mengirimkannya ulang setiap backend restart. Kalau lastSeen diisi jam
  // server, perangkat mati tampil online lagi setiap restart.
  test('pesan retained basi TIDAK membuat perangkat tampak online', async () => {
    const s = states();
    const bridge = createCommandBridge({ pool: buatPool(), mqtt: buatMqtt(), states: s });

    // Status berumur 2 jam, persis seperti yang dikirim ulang broker saat boot.
    const lama = Date.now() - 2 * 60 * 60 * 1000;
    const hasil = await bridge.handleStatus({ phase: 'Memilah', ts: lama });

    assert.equal(hasil.ok, true);
    assert.equal(s.device.phase, 'Memilah', 'phase tetap diperbarui');
    assert.equal(Date.parse(s.device.lastSeen), lama,
      'lastSeen harus memakai jam perangkat, bukan jam server');
    const umur = Date.now() - Date.parse(s.device.lastSeen);
    assert.ok(umur > 15_000, 'harus terbaca offline, bukan online');
  });

  test('status tanpa ts tidak mengarang lastSeen', async () => {
    const s = states();
    const bridge = createCommandBridge({ pool: buatPool(), mqtt: buatMqtt(), states: s });

    const hasil = await bridge.handleStatus({ phase: 'Siap' });
    assert.equal(hasil.ok, true);
    assert.equal(s.device.phase, 'Siap');
    assert.equal(s.device.lastSeen, null,
      'tanpa ts, perangkat tidak boleh dianggap online');
  });

  test('jam perangkat yang melompat jauh ke depan dibatasi ke jam server', async () => {
    const s = states();
    const bridge = createCommandBridge({ pool: buatPool(), mqtt: buatMqtt(), states: s });

    await bridge.handleStatus({ ts: Date.now() + 5 * 60 * 60 * 1000 });
    const selisih = Date.parse(s.device.lastSeen) - Date.now();
    assert.ok(selisih < 60_000, `lastSeen tidak boleh 5 jam di masa depan (${selisih}ms)`);
  });

  test('ts sampah ditolak, tidak dianggap tanggal sah', async () => {
    const bridge = createCommandBridge({ pool: buatPool(), mqtt: buatMqtt(), states: states() });
    for (const ts of ['5', true, 'kemarin', {}, NaN]) {
      const hasil = await bridge.handleStatus({ ts });
      assert.equal(hasil.ok, false, `ts ${JSON.stringify(ts)} seharusnya ditolak`);
    }
  });

  test('status tidak sah tidak mengubah state sama sekali', async () => {
    const s = states();
    const sebelum = JSON.stringify(s.device);
    const bridge = createCommandBridge({ pool: buatPool(), mqtt: buatMqtt(), states: s });

    const hasil = await bridge.handleStatus({ mode: 'terbang', angles: [1, 2, 3] });
    assert.equal(hasil.ok, false);
    assert.equal(JSON.stringify(s.device), sebelum);
  });

  test('field yang tidak dikirim tidak menimpa nilai lama', async () => {
    const s = states();
    s.device.mode = 'auto';
    s.device.phase = 'Memilah';
    const bridge = createCommandBridge({ pool: buatPool(), mqtt: buatMqtt(), states: s });

    await bridge.handleStatus({ running: true, ts: Date.now() });
    assert.equal(s.device.mode, 'auto', 'mode lama harus bertahan');
    assert.equal(s.device.phase, 'Memilah', 'phase lama harus bertahan');
    assert.equal(s.device.running, true);
  });
});

describe('validateStatus', () => {
  test('menerima object kosong (semua field opsional)', () => {
    assert.deepEqual(validateStatus({}), []);
  });

  test('menolak sudut di luar 0-180 dan jumlah yang salah', () => {
    assert.ok(validateStatus({ angles: [90, 90, 90, 90, 90, 181] }).length > 0);
    assert.ok(validateStatus({ angles: [90, 90, 90] }).length > 0);
    assert.ok(validateStatus({ angles: 'enam' }).length > 0);
  });

  test('menolak kategori yang tidak ada di alat', () => {
    assert.ok(validateStatus({ category: 'Pelangi' }).length > 0);
    assert.deepEqual(validateStatus({ category: null }), []);
  });

  test('menolak array dan null sebagai body', () => {
    assert.ok(validateStatus([]).length > 0);
    assert.ok(validateStatus(null).length > 0);
  });
});

// ── onMessage ───────────────────────────────────────────────────────────────
describe('onMessage', () => {
  test('merutekan ack dan status ke handler yang benar', async () => {
    const s = states();
    const pool = buatPool({ command: baris({ status: 'dispatched' }) });
    const bridge = createCommandBridge({ pool, mqtt: buatMqtt(), states: s });

    const ack = await bridge.onMessage(TOPICS.ack, { id: 7, status: 'completed' });
    assert.equal(ack.ok, true);

    const status = await bridge.onMessage(TOPICS.status, { running: true });
    assert.equal(status.ok, true);
    assert.equal(s.device.running, true);
  });

  test('topik asing diabaikan, tidak melempar', async () => {
    const bridge = createCommandBridge({ pool: buatPool(), mqtt: buatMqtt(), states: states() });
    assert.equal(await bridge.onMessage('clara/esp2/telemetry', {}), null);
  });

  test('topics yang didaftarkan hanya ack dan status', () => {
    const bridge = createCommandBridge({ pool: buatPool(), mqtt: buatMqtt(), states: states() });
    assert.deepEqual(bridge.topics.sort(), [TOPICS.ack, TOPICS.status].sort());
    // cmd hanya ditulis, tidak pernah didengar — backend tidak boleh menerima
    // perintahnya sendiri.
    assert.ok(!bridge.topics.includes(TOPICS.cmd));
  });
});
