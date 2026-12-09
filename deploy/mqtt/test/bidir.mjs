// ── Tes dua arah: klien "luar" (wss) → subscriber lokal ──────────────────────
// Membuktikan broker meneruskan pesan dari jalur WAN ke backend di rumah,
// sekaligus mengukur latensi publish→deliver.
//
// Pemakaian (dari laptop di luar rumah):
//   node bidir.mjs wss://mqtt.farelfirdaus.site <user> <pass>
//
// Catatan: bagian subscriber memakai mqtt://127.0.0.1:1883, jadi tes ini paling
// akurat dijalankan DI SERVER. Dari laptop, gunakan ws-probe.mjs.
import mqtt from 'mqtt';

const [url, user, pass] = process.argv.slice(2);
if (!url || !user) { console.error('usage: node bidir.mjs <wss-url> <user> <pass>'); process.exit(2); }
const local = 'mqtt://127.0.0.1:1883';

const subLocal = mqtt.connect(local, { username: user, password: pass, clientId: 'bidir-local', reconnectPeriod: 0 });
const remote = mqtt.connect(url, { username: user, password: pass, clientId: 'bidir-remote', reconnectPeriod: 0 });

let sentAt = 0;
const timer = setTimeout(() => { console.log('✗ TIMEOUT'); process.exit(1); }, 15000);
const done = (code, msg) => {
  clearTimeout(timer);
  console.log(msg);
  subLocal.end(true); remote.end(true);
  process.exit(code);
};

subLocal.on('connect', () => {
  console.log('✓ subscriber lokal terhubung (127.0.0.1:1883)');
  subLocal.subscribe('clara/esp2/event', { qos: 1 }, () => {
    remote.on('connect', () => {
      console.log(`✓ klien "luar" terhubung (${url})`);
      setTimeout(() => {
        sentAt = Date.now();
        remote.publish('clara/esp2/event', JSON.stringify({
          eid: 'bidir-' + sentAt, seq: 7, col: 'yellow', ok: true,
        }), { qos: 1 });
        console.log('→ publish dari luar (qos 1)');
      }, 300);
    });
  });
});

subLocal.on('message', (topic, payload) => {
  const latency = sentAt ? Date.now() - sentAt : -1;
  console.log(`✓ diterima di subscriber lokal: ${topic} → ${payload.toString()}`);
  done(0, `✓✓ DUA ARAH OK — latensi WAN (publish luar → subscriber rumah): ${latency} ms`);
});

for (const c of [subLocal, remote]) c.on('error', e => done(1, '✗ ERROR: ' + e.message));
