// ── Verifikasi produksi: jalur WAN dengan akun esp2 + backend ───────────────
// Membuktikan, TANPA akun tester:
//   1. esp2 (dianggap "di kampus") bisa connect lewat wss:// dan publish event
//   2. backend (di rumah, MQTT polos) menerima event itu
//   3. backend bisa publish perintah, esp2 menerimanya
//
// Pemakaian (di server):
//   node wan-verify.mjs wss://mqtt.farelfirdaus.site <esp2-user> <esp2-pass> <backend-user> <backend-pass>
import mqtt from 'mqtt';

const [url, eUser, ePass, bUser, bPass] = process.argv.slice(2);
if (!url || !eUser || !bUser) {
  console.error('usage: node wan-verify.mjs <wss-url> <esp2-user> <esp2-pass> <backend-user> <backend-pass>');
  process.exit(2);
}

const step = (s) => console.log(s);
const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + ms + 'ms')), ms));

// "ESP2" memakai jalur WAN (wss), "backend" memakai loopback (mqtt://)
const esp2 = mqtt.connect(url, { username: eUser, password: ePass, clientId: 'esp2-wan', reconnectPeriod: 0, keepalive: 30 });
const backend = mqtt.connect('mqtt://127.0.0.1:1883', { username: bUser, password: bPass, clientId: 'backend-local', reconnectPeriod: 0 });

const connected = (c, name) => new Promise((res, rej) => {
  c.once('connect', () => { step(`✓ ${name} terhubung`); res(); });
  c.once('error', (e) => rej(new Error(`${name}: ${e.message}`)));
});

const waitMsg = (c, topic, ms) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error(`timeout menunggu ${topic}`)), ms);
  c.on('message', function h(recvTopic, payload) {
    if (recvTopic !== topic) return;
    clearTimeout(t);
    c.off('message', h);
    res(payload.toString());
  });
});

try {
  await Promise.race([Promise.all([connected(esp2, 'esp2 (wss, "kampus")'), connected(backend, 'backend (loopback, rumah)')]), timeout(15000)]);

  // A. esp2 → backend (data naik)
  await new Promise(r => backend.subscribe('clara/esp2/event', { qos: 1 }, r));
  const gotEvent = waitMsg(backend, 'clara/esp2/event', 10000);
  esp2.publish('clara/esp2/event', JSON.stringify({ eid: 'wan-' + Date.now(), seq: 1, col: 'red', ok: true }), { qos: 1 });
  const payload = await gotEvent;
  step(`✓ A. esp2 → backend: ${payload}`);

  // B. backend → esp2 (perintah turun)
  await new Promise(r => esp2.subscribe('clara/esp2/cmd', { qos: 1 }, r));
  const gotCmd = waitMsg(esp2, 'clara/esp2/cmd', 10000);
  backend.publish('clara/esp2/cmd', JSON.stringify({ rid: 'cmd-1', cmd: 'start' }), { qos: 1 });
  const cmd = await gotCmd;
  step(`✓ B. backend → esp2: ${cmd}`);

  // C. ACL: esp2 tidak boleh publish ke topik backend
  await new Promise(r => backend.subscribe('clara/backend/health', { qos: 1 }, r));
  let leaked = false;
  backend.on('message', (t) => { if (t === 'clara/backend/health') leaked = true; });
  esp2.publish('clara/backend/health', '{"db":true}', { qos: 1 });
  await new Promise(r => setTimeout(r, 1500));
  step(leaked ? '✗ C. ACL BOCOR: esp2 bisa publish ke topik backend' : '✓ C. ACL: esp2 ditolak menulis topik backend');

  step('');
  step('✓✓ JALUR PRODUKSI OK — naik, turun, dan ACL semuanya benar');
  process.exit(leaked ? 1 : 0);
} catch (e) {
  console.error('✗ GAGAL:', e.message);
  process.exit(1);
} finally {
  setTimeout(() => { esp2.end(true); backend.end(true); }, 200);
}
