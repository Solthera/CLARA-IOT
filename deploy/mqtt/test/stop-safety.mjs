#!/usr/bin/env node
// Uji: STOP tidak boleh terkunci oleh perintah yang menggantung.
//
// Ini perbaikan keselamatan. Sebelumnya, kalau ESP2 tidak pernah mengirim ACK,
// tombol Stop mati selama 30 detik (sampai timeout) justru saat robot bergerak.
// Penjagaan antrean itu untuk mencegah perintah saling bertabrakan, bukan untuk
// mencegah berhenti.
//
// Juga diuji: perintah yang tertimpa ditandai 'superseded', bukan 'failed' —
// ia tidak gagal, ia digantikan.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);
const ROOT = '/home/farel/CLARA-IOT';
const API = 'http://127.0.0.1:3001';

function secrets() {
  const out = {};
  for (const line of readFileSync(`${ROOT}/deploy/mqtt/.secrets.txt`, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.+)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}
const S = secrets();

const pub = (topic, body) => execFileP('docker', [
  'exec', 'clara-mosquitto', 'mosquitto_pub',
  '-h', '127.0.0.1', '-p', '1883',
  '-u', S.MQTT_ESP2_USER, '-P', S.MQTT_ESP2_PASS,
  '-t', topic, '-q', '1', '-m', JSON.stringify(body),
]).catch(() => { throw new Error(`publish gagal ke ${topic}`); });

let cookie = '';
async function api(method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}

const hasil = [];
const cek = (nama, lulus, detail = '') => {
  hasil.push({ nama, lulus, detail });
  console.log(`${lulus ? '  LULUS' : '  GAGAL'}  ${nama}${detail ? `  — ${detail}` : ''}`);
};

async function utama() {
  console.log('═══ UJI: STOP TIDAK BOLEH TERKUNCI ═══\n');

  const pass = process.env.CLARA_ADMIN_PASS;
  if (!pass) { console.error('CLARA_ADMIN_PASS belum di-set'); process.exit(1); }
  cek('login admin', (await api('POST', '/api/login', { username: 'admin', password: pass })).status === 200);

  // Perangkat online. `running: false` PENTING: /api/source menolak ganti
  // sumber selama robot dianggap berjalan, jadi kalau di sini `true`, uji ini
  // diam-diam berjalan di sumber simulator dan tidak menguji jalur MQTT.
  await pub('clara/esp2/status', { mode: 'auto', running: false, phase: 'Memilah', ts: Date.now() });
  await new Promise(r => setTimeout(r, 700));

  const sw = await api('POST', '/api/source', { source: 'device' });
  cek('pindah ke sumber device', sw.status === 200, `HTTP ${sw.status}`);

  // Perintah 1 yang TIDAK akan pernah di-ACK — meniru ESP2 diam.
  const c1 = await api('POST', '/api/commands', { type: 'mode', payload: { mode: 'manual' } });
  cek('perintah pertama terkirim', c1.status === 202, JSON.stringify(c1.body));

  // Inti uji: perintah kedua (bukan stop) HARUS ditolak.
  const c2 = await api('POST', '/api/commands', { type: 'mode', payload: { mode: 'auto' } });
  cek('perintah biasa kedua ditolak selama antrean menggantung',
    c2.status === 409, `HTTP ${c2.status}`);

  // Inti perbaikan: STOP harus DITERIMA walaupun antrean menggantung.
  const stop = await api('POST', '/api/commands', { type: 'stop' });
  cek('STOP DITERIMA walaupun ada perintah menggantung',
    stop.status === 202, `HTTP ${stop.status} ${JSON.stringify(stop.body)}`);

  // Yang tertimpa harus 'superseded', bukan 'failed'.
  const dash = await api('GET', '/api/dashboard');
  const lama = (dash.body?.commands || []).find(c => c.id === c1.body?.id);
  cek('perintah yang tertimpa ditandai superseded (bukan failed)',
    lama?.status === 'superseded', `status=${lama?.status}`);

  const stopRow = (dash.body?.commands || []).find(c => c.id === stop.body?.id);
  cek('stop tercatat di riwayat', !!stopRow, `status=${stopRow?.status}, transport=${stopRow?.transport}`);

  // ACK stop, lalu pastikan antrean bersih.
  await pub('clara/esp2/ack', { id: stop.body?.id, status: 'completed', message: 'Robot stopped' });
  await new Promise(r => setTimeout(r, 800));
  const h = await api('GET', '/api/health');
  cek('antrean kosong setelah stop di-ACK', h.body?.queue === 0, `queue=${h.body?.queue}`);

  await api('POST', '/api/source', { source: 'simulator' });

  const lulus = hasil.filter(x => x.lulus).length;
  console.log(`\n═══ ${lulus}/${hasil.length} LULUS ═══`);
  if (lulus !== hasil.length) {
    for (const x of hasil.filter(y => !y.lulus)) console.log(`  - ${x.nama} (${x.detail})`);
    process.exitCode = 1;
  }
}

process.on('unhandledRejection', err => {
  console.error('\n[uji] berhenti:', err?.message || 'kesalahan');
  process.exit(1);
});
utama().catch(err => {
  console.error('\n[uji] berhenti:', err?.message || 'kesalahan');
  process.exitCode = 1;
});
