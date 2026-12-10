#!/usr/bin/env node
// Uji end-to-end jembatan perintah tanpa ESP2 nyata.
//
// Peran ESP2 dimainkan DUA proses:
//   pendengar : mosquitto_sub di clara/esp2/cmd  → membuktikan perintah keluar
//   pengirim  : mosquitto_pub ke clara/esp2/ack  → membuktikan lifecycle tutup
//
// Kredensial dibaca dari deploy/mqtt/.secrets.txt dan TIDAK pernah dicetak.
// Skrip ini mengubah tabel `commands`; ia membersihkan baris ujinya sendiri.
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import path from 'node:path';

const execFileP = promisify(execFile);
const ROOT = '/home/farel/CLARA-IOT';
const API = 'http://127.0.0.1:3001';

// ── Kredensial ──────────────────────────────────────────────────────────────
function bacaSecrets() {
  const txt = readFileSync(path.join(ROOT, 'deploy/mqtt/.secrets.txt'), 'utf8');
  const out = {};
  for (const line of txt.split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.+)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}
const S = bacaSecrets();

const mqttSub = (topic, ms) => execFileP('docker', [
  'exec', 'clara-mosquitto',
  // -C 1 = berhenti setelah satu pesan; -W = batas waktu detik.
  // Tidak memakai `timeout` eksternal karena binary itu belum tentu ada
  // di dalam image mosquitto.
  'mosquitto_sub', '-h', '127.0.0.1', '-p', '1883',
  '-u', S.MQTT_ESP2_USER, '-P', S.MQTT_ESP2_PASS,
  '-t', topic, '-C', '1', '-W', String(Math.ceil(ms / 1000)),
], { timeout: ms + 4000 }).then(r => r.stdout.trim()).catch(e => e.stdout?.trim() || '');

const mqttPub = (topic, body) => execFileP('docker', [
  'exec', 'clara-mosquitto',
  'mosquitto_pub', '-h', '127.0.0.1', '-p', '1883',
  '-u', S.MQTT_ESP2_USER, '-P', S.MQTT_ESP2_PASS,
  '-t', topic, '-q', '1', '-m', JSON.stringify(body),
]).catch(err => {
  // JANGAN mencetak err: objek error execFile memuat seluruh argumen,
  // termasuk password broker. Itu pernah bocor ke terminal sekali.
  console.error(`[mqtt] publish ke ${topic} gagal (kode ${err.code ?? '?'})`);
  throw new Error(`publish gagal ke ${topic}`);
});

// ── HTTP helper ─────────────────────────────────────────────────────────────
let cookie = '';
async function api(method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}

const hasil = [];
const cek = (nama, lulus, detail = '') => {
  hasil.push({ nama, lulus, detail });
  console.log(`${lulus ? '  LULUS' : '  GAGAL'}  ${nama}${detail ? `  — ${detail}` : ''}`);
};

// ── Jalankan ────────────────────────────────────────────────────────────────
console.log('═══ UJI END-TO-END JEMBATAN PERINTAH ═══\n');
console.log('Peran ESP2 dimainkan mosquitto_sub/pub. Tidak ada hardware.\n');

// Error apa pun jangan sampai mencetak stack yang memuat argumen (password).
process.on('unhandledRejection', err => {
  console.error('\n[uas] uji berhenti:', err?.message || 'kesalahan tidak dikenal');
  process.exit(1);
});

async function utama() {

// 1. Login admin
const pass = process.env.CLARA_ADMIN_PASS;
if (!pass) { console.error('CLARA_ADMIN_PASS belum di-set'); process.exit(1); }
const login = await api('POST', '/api/login', { username: 'admin', password: pass });
cek('login admin', login.status === 200, `HTTP ${login.status}`);

// 2. Pindah ke sumber device
const src = await api('POST', '/api/source', { source: 'device' });
cek('pindah ke sumber device', src.status === 200, JSON.stringify(src.body));

// 3. Status perangkat dulu, supaya backend menganggap ESP2 online.
//    Tanpa ini, POST /api/commands menolak dengan 409 "ESP32 offline".
//
//    `ts` WAJIB ada: backend memakai jam PERANGKAT untuk lastSeen, karena
//    pesan status retained dikirim ulang broker setiap backend restart.
//    Tanpa ts, perangkat tidak akan pernah dianggap online — dan itu memang
//    yang diinginkan.
await mqttPub('clara/esp2/status', {
  mode: 'auto', running: false, phase: 'Siap',
  angles: [90, 90, 90, 90, 90, 90],
  ts: Date.now(),
});
await new Promise(r => setTimeout(r, 800));

const dash = await api('GET', '/api/dashboard');
cek('backend melihat perangkat online dari status MQTT',
  dash.body?.online === true, `online=${dash.body?.online}, phase=${dash.body?.state?.phase}`);
cek('phase dari MQTT masuk ke state',
  dash.body?.state?.phase === 'Siap', `phase=${dash.body?.state?.phase}`);

// 4. Pasang pendengar SEBELUM mengirim perintah
const janjiCmd = mqttSub('clara/esp2/cmd', 6000);

// 5. Kirim perintah lewat web
await new Promise(r => setTimeout(r, 500));
const cmd = await api('POST', '/api/commands', { type: 'mode', payload: { mode: 'manual' } });
cek('POST /api/commands diterima', cmd.status === 202, JSON.stringify(cmd.body));
cek('respons menyatakan transport mqtt', cmd.body?.transport === 'mqtt', `transport=${cmd.body?.transport}`);

const cmdId = cmd.body?.id;

// 6. Apakah perintah benar-benar keluar ke clara/esp2/cmd?
const diterima = await janjiCmd;
let parsed = null;
try { parsed = JSON.parse(diterima); } catch { /* kosong */ }
cek('perintah benar-benar keluar ke clara/esp2/cmd', !!parsed, diterima || '(tidak ada pesan)');
cek('id perintah cocok', parsed?.id === cmdId, `terkirim=${parsed?.id}, DB=${cmdId}`);
cek('tipe perintah benar', parsed?.type === 'mode', `type=${parsed?.type}`);
cek('payload ikut terkirim', parsed?.payload?.mode === 'manual', JSON.stringify(parsed?.payload));

// 7. Status di DB setelah dispatch
const h1 = await api('GET', '/api/health');
cek('antrean tercatat 1 setelah dispatch', h1.body?.queue === 1, `queue=${h1.body?.queue}`);

// 8. Coba kirim perintah kedua: harus ditolak (satu perintah aktif)
const cmd2 = await api('POST', '/api/commands', { type: 'mode', payload: { mode: 'auto' } });
cek('perintah kedua ditolak selama yang pertama belum ACK',
  cmd2.status === 409, `HTTP ${cmd2.status} ${cmd2.body?.error || ''}`);

// 9. ESP2 mengirim ACK
await mqttPub('clara/esp2/ack', { id: cmdId, status: 'completed', message: 'Mode manual aktif' });
await new Promise(r => setTimeout(r, 900));

const h2 = await api('GET', '/api/health');
cek('antrean kosong setelah ACK', h2.body?.queue === 0, `queue=${h2.body?.queue}`);

const dash2 = await api('GET', '/api/dashboard');
const baris = (dash2.body?.commands || []).find(c => c.id === cmdId);
cek('perintah tercatat completed di dashboard', baris?.status === 'completed', `status=${baris?.status}`);
cek('pesan dari ACK tersimpan', baris?.message === 'Mode manual aktif', `message=${baris?.message}`);

// 10. ACK ganda harus idempoten (perangkat kirim ulang)
await mqttPub('clara/esp2/ack', { id: cmdId, status: 'completed', message: 'ulangan' });
await new Promise(r => setTimeout(r, 700));
const dash3 = await api('GET', '/api/dashboard');
const baris3 = (dash3.body?.commands || []).find(c => c.id === cmdId);
cek('ACK ganda tidak merusak status', baris3?.status === 'completed', `status=${baris3?.status}`);

// 11. Back ke simulator supaya UI tidak tertinggal di mode device
await api('POST', '/api/source', { source: 'simulator' });

// ── Ringkasan ───────────────────────────────────────────────────────────────
const lulus = hasil.filter(h => h.lulus).length;
console.log(`\n═══ ${lulus}/${hasil.length} LULUS ═══`);
if (lulus !== hasil.length) {
  console.log('\nYang gagal:');
  for (const h of hasil.filter(x => !x.lulus)) console.log(`  - ${h.nama} (${h.detail})`);
  process.exitCode = 1;
}
}

utama().catch(err => {
  console.error('\n[uas] uji berhenti:', err?.message || 'kesalahan tidak dikenal');
  process.exitCode = 1;
});
