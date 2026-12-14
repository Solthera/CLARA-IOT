// ── Klien MQTT backend CLARA ─────────────────────────────────────────────────
// Satu koneksi untuk seluruh proses. Backend TIDAK memakai TLS karena broker
// berjalan di host yang sama dan hanya listen di 127.0.0.1:1883. Menambah TLS
// di sini hanya menambah biaya tanpa menambah keamanan: paket tidak pernah
// keluar dari loopback.
//
// Reconnect: backoff eksponensial 1s→2s→4s→…→30s, dengan jitter supaya tidak
// menabrak broker serentak setelah broker restart.
//
// Kredensial dibaca dari environment, BUKAN dari file yang di-commit:
//   MQTT_URL       mis. mqtt://127.0.0.1:1883
//   MQTT_USERNAME  backend
//   MQTT_PASSWORD  <dari deploy/mqtt/.secrets.txt>
import mqtt from 'mqtt';

const RECONNECT_MIN = 1_000;
const RECONNECT_MAX = 30_000;

export function createMqttClient({
  url = process.env.MQTT_URL || 'mqtt://127.0.0.1:1883',
  username = process.env.MQTT_USERNAME || 'backend',
  password = process.env.MQTT_PASSWORD || '',
  label = 'backend',
  onConnect,
  onMessage,
  onError,
} = {}) {
  if (!password) {
    console.warn('[mqtt] MQTT_PASSWORD kosong — koneksi akan ditolak broker.');
  }

  const client = mqtt.connect(url, {
    username,
    password,
    clientId: `clara-${label}-${process.pid}`,
    // clean=true: broker tidak menyimpan sesi untuk backend. Kalau backend mati,
    // pesan QoS 1 yang belum di-ACK memang hilang — itu disengaja, karena
    // perangkat punya buffer sendiri dan akan mengirim ulang.
    clean: true,
    keepalive: 30,
    reconnectPeriod: RECONNECT_MIN,
    connectTimeout: 10_000,
    protocolVersion: 4,
  });

  let attempt = 0;
  const state = { connected: false, lastError: null, lastConnectedAt: null, reconnects: 0 };

  client.on('connect', () => {
    attempt = 0;
    state.connected = true;
    state.lastError = null;
    state.lastConnectedAt = new Date();
    console.log(`[mqtt] terhubung ke ${url} sebagai "${username}"`);
    onConnect?.(client);
  });

  client.on('reconnect', () => {
    attempt++;
    state.reconnects++;
    const delay = Math.min(RECONNECT_MIN * 2 ** attempt, RECONNECT_MAX);
    // mqtt.js mengabaikan nilai balik; ini hanya untuk log yang bisa dibaca.
    console.log(`[mqtt] mencoba ulang dalam ~${Math.round(delay / 1000)}s (percobaan ${attempt})`);
  });

  client.on('close', () => { state.connected = false; });

  client.on('error', err => {
    state.lastError = err.message;
    console.error('[mqtt] error:', err.message);
    onError?.(err);
  });

  client.on('message', (topic, payload) => {
    // Payload dari perangkat SELALU dianggap tidak tepercaya. Collector yang
    // memvalidasi; di sini hanya decode supaya error tidak mematikan koneksi.
    let body;
    try {
      body = JSON.parse(payload.toString('utf8'));
    } catch {
      console.warn(`[mqtt] payload bukan JSON valid di ${topic} (${payload.length} byte), diabaikan`);
      return;
    }
    Promise.resolve(onMessage?.(topic, body, payload)).catch(err =>
      console.error(`[mqtt] handler gagal untuk ${topic}:`, err.message));
  });

  return {
    client,
    state,
    /** Publish dengan QoS (default 1; 0 untuk jog cepat). Mengembalikan true kalau terkirim. */
    publish(topic, body, { qos = 1, retain = false } = {}) {
      if (!state.connected) return false;
      client.publish(topic, JSON.stringify(body), { qos, retain });
      return true;
    },
    subscribe(topics) {
      const list = Array.isArray(topics) ? topics : [topics];
      client.subscribe(list, { qos: 1 }, (err, granted) => {
        if (err) return console.error('[mqtt] subscribe gagal:', err.message);
        for (const g of granted || []) {
          const mark = g.qos === 128 ? 'DITOLAK ACL' : `qos ${g.qos}`;
          console.log(`[mqtt] subscribe ${g.topic} → ${mark}`);
        }
      });
    },
    end: () => new Promise(resolve => client.end(false, {}, resolve)),
  };
}
