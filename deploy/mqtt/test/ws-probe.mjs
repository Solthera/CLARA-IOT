// ── Tes MQTT-over-WebSocket CLARA ────────────────────────────────────────────
// Membuktikan: connect lewat ws:// atau wss://, subscribe, publish, round-trip.
// Dipakai untuk spike Fase 0 — dari laptop di luar rumah.
//
// Persiapan:
//   cd deploy/mqtt/test && npm install
//
// Pemakaian:
//   node ws-probe.mjs ws://127.0.0.1:9001 tester '<pass>'          # dari server
//   node ws-probe.mjs wss://mqtt.farelfirdaus.site tester '<pass>' # dari luar rumah
//
// Exit code 0 = lulus, 1 = gagal, 2 = argumen kurang.
import mqtt from 'mqtt';

const [url, user, pass] = process.argv.slice(2);
if (!url || !user) {
  console.error('usage: node ws-probe.mjs <ws-url> <user> <pass>');
  process.exit(2);
}

const sub = mqtt.connect(url, {
  username: user,
  password: pass,
  clientId: 'clara-probe-' + Math.random().toString(16).slice(2, 8),
  keepalive: 30,
  connectTimeout: 10000,
  reconnectPeriod: 0,
});

let done = false;
const finish = (code, msg) => {
  if (done) return;
  done = true;
  console.log(msg);
  sub.end(true);
  process.exit(code);
};

const timer = setTimeout(() => finish(1, '✗ TIMEOUT: tidak ada pesan dalam 10 detik'), 10000);

sub.on('connect', () => {
  console.log(`✓ CONNECTED via ${url}`);
  const scheme = new URL(url).protocol.replace(':', '');
  const kind = (scheme === 'ws' || scheme === 'wss') ? 'websocket' : 'tcp (MQTT polos)';
  console.log(`  transport: ${kind}`);
  sub.subscribe('clara/esp2/event', { qos: 1 }, err => {
    if (err) return finish(1, '✗ subscribe gagal: ' + err.message);
    console.log('✓ SUBSCRIBED clara/esp2/event (qos 1)');
    sub.publish('clara/esp2/event', JSON.stringify({
      eid: 'ws-proof-' + Date.now(), seq: 1, col: 'red', ok: true,
    }), { qos: 1 }, err2 => {
      if (err2) return finish(1, '✗ publish gagal: ' + err2.message);
      console.log('✓ PUBLISHED (qos 1)');
    });
  });
});

sub.on('message', (topic, payload) => {
  clearTimeout(timer);
  console.log(`✓ RECEIVED ${topic} → ${payload.toString()}`);
  finish(0, '✓✓ ROUND-TRIP OK — MQTT over WebSocket berfungsi');
});

sub.on('error', err => { clearTimeout(timer); finish(1, '✗ ERROR: ' + err.message); });
sub.on('close', () => { if (!done) finish(1, '✗ connection closed sebelum round-trip'); });
