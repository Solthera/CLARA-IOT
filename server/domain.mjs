export const METRICS = {
  voltage: { label: 'Servo voltage', unit: 'V', min: 0, max: 36, sensor: 'INA226' },
  current: { label: 'Servo current', unit: 'A', min: 0, max: 50, sensor: 'INA226' },
  power: { label: 'Power', unit: 'W', min: 0, max: 1800, sensor: 'INA226' },
  energy: { label: 'Energy', unit: 'Wh', min: 0, max: 1e9, sensor: 'INA226' },
  grip_force: { label: 'Grip force', unit: 'N', min: 0, max: 1000, sensor: 'GRIPPER' },
  presence: { label: 'Box detected', unit: 'bool', min: 0, max: 1, sensor: 'IR' },
  red: { label: 'Red channel', unit: 'raw', min: 0, max: 65535, sensor: 'COLOR' },
  green: { label: 'Green channel', unit: 'raw', min: 0, max: 65535, sensor: 'COLOR' },
  blue: { label: 'Blue channel', unit: 'raw', min: 0, max: 65535, sensor: 'COLOR' },
  // Penghitung per lajur keluaran. Nilainya KUMULATIF sejak sesi dimulai
  // (firmware tidak mengirim selisih), jadi grafiknya menanjak — itu disengaja:
  // menghitung selisih di server akan salah setiap kali perangkat restart.
  // Tiga lajur mengikuti kanal RGB: lajur 1 = R, lajur 2 = G, lajur 3 = B.
  count_r: { label: 'Lane count (R)', unit: 'count', min: 0, max: 1e9, sensor: 'IR' },
  count_g: { label: 'Lane count (G)', unit: 'count', min: 0, max: 1e9, sensor: 'IR' },
  count_b: { label: 'Lane count (B)', unit: 'count', min: 0, max: 1e9, sensor: 'IR' },
};
export const SERVO_NAMES = ['Capit', 'Rotasi pergelangan', 'Tekuk pergelangan', 'Siku', 'Bahu', 'Dasar'];
export const SERVO_CHANNELS = [0, 1, 2, 3, 4, 5];
export const SERVO_LIMITS = {
  0: [0, 90],   // CH 0 : Claw (0-90°)
  1: [0, 180],  // CH 1 : Rotate
  2: [0, 180],  // CH 2 : Wrist
  3: [0, 180],  // CH 3 : Elbow
  4: [0, 180],  // CH 4 : Shoulder
  5: [0, 180],  // CH 5 : Base
};
export const HOME_ANGLES = [0, 90, 90, 90, 90, 90];
export const JOG_JOINTS = ['claw', 'rotate', 'wrist', 'elbow', 'shoulder', 'base'];
export const PERIODS = [1, 3, 7, 14, 30];
export const PHASES = ['Siap', 'Deteksi objek', 'Baca warna', 'Mencengkeram', 'Mengangkat', 'Memilah', 'Melepas', 'Kembali'];
export const BOX_COLORS = ['Merah', 'Kuning', 'Biru', 'Hijau', 'Hitam', 'Tidak dikenal'];
export const ACCEPTED_COLORS = ['Merah', 'Kuning', 'Biru'];
export function validateMeasurement(row) {
  const errors = [];
  const metric = METRICS[row.sensor_id];
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(String(row.device_id ?? ''))) errors.push('Invalid device_id');
  if (!metric) errors.push('Unknown sensor_id');
  if (typeof row.value !== 'number' || !Number.isFinite(row.value)) errors.push('value must be numeric');
  else if (metric && (row.value < metric.min || row.value > metric.max || (row.sensor_id === 'presence' && ![0, 1].includes(row.value)))) errors.push('value is outside the sensor range');
  if (metric && row.unit !== metric.unit) errors.push(`unit must be ${metric.unit}`);
  const time = typeof row.timestamp === 'string' ? Date.parse(row.timestamp) : NaN;
  if (!Number.isFinite(time) || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(row.timestamp ?? '')) errors.push('timestamp must be ISO 8601 with timezone');
  else if (time > Date.now() + 60000) errors.push('timestamp is in the future');
  return errors;
}
export function validateCommand(type, payload = {}, state = {}) {
  if (!['start', 'stop', 'mode', 'servo', 'diagnostic', 'home', 'color', 'calibrate'].includes(type)) return 'Unknown command type';
  if (type === 'start' && state.mode !== 'auto') return 'Activate Autonomous mode first';
  if (type === 'start' && state.running) return 'Sorting is already running';
  if (['color', 'calibrate'].includes(type) && state.running) return 'Stop sorting before running color sensor commands';
  if (type === 'home' && (state.running || state.mode !== 'manual')) return 'Stop sorting and activate Manual mode first';
  if (['servo', 'diagnostic'].includes(type)) {
    if (state.running || state.mode !== 'manual') return 'Stop sorting and activate Manual mode first';
    if (!Number.isInteger(payload.channel) || !SERVO_CHANNELS.includes(payload.channel)) return 'Invalid servo channel (expected 0–5)';
    if (type === 'servo') {
      const [min, max] = SERVO_LIMITS[payload.channel];
      if (!Number.isFinite(payload.angle) || payload.angle < min || payload.angle > max)
        return `Angle for CH ${payload.channel} must be between ${min} and ${max} degrees`;
    }
  }
  if (type === 'mode' && !['manual', 'auto', 'gamepad'].includes(payload.mode)) return 'Invalid control mode';
  if (type === 'mode' && state.running) return 'Stop the robot before switching modes';
  return null;
}
export function validateJog(body = {}, state = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 400, error: 'Invalid jog payload' };
  const { joint, dir } = body;
  if (![...JOG_JOINTS, 'all'].includes(joint)) return { status: 400, error: 'Unknown joint name' };
  if (![-1, 0, 1].includes(dir)) return { status: 400, error: 'dir must be -1, 0, or 1' };
  if (joint === 'all' && dir !== 0) return { status: 400, error: 'all joint only supports dir 0 (stop)' };
  if (dir !== 0 && (state.running || state.mode !== 'manual')) {
    return { status: 409, error: 'Activate Manual mode first. Web keyboard jog is locked while PS4 or Autonomous mode is active.' };
  }
  return null;
}
// ── RFID ────────────────────────────────────────────────────────────────────
// UID dari RC522 datang dalam berbagai format: "AA:BB:CC:DD" (firmware ESP1),
// "aa-bb-cc-dd", atau "AABBCCDD". Semua dinormalkan ke huruf besar tanpa
// pemisah supaya kartu yang sama tidak terdaftar dua kali.
// Mengembalikan null kalau tidak valid — pemanggil wajib memeriksa ini.
export function normUid(input) {
  const raw = String(input ?? '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (!/^[0-9A-F]{4,32}$/.test(raw) || raw.length % 2 !== 0) return null;
  return raw;
}

// Format tampilan: AABBCCDD → AA:BB:CC:DD
export const prettyUid = uid => (uid.match(/../g) || []).join(':');

// Keputusan akses. Sengaja fungsi murni supaya bisa diuji tanpa DB.
//   card = baris rfid_cards atau null
// Mengembalikan { result, label } dengan result ∈ granted|denied|unknown|inactive
export function decideTap(card) {
  if (!card) return { result: 'unknown', label: '' };
  if (!card.active) return { result: 'inactive', label: card.label || '' };
  return { result: 'granted', label: card.label || '' };
}

// Validasi payload RFID dari perangkat.
// MQTT tidak punya HTTP 400, jadi validasi ini satu-satunya penjaga.
export function validateRfidPayload(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ['payload harus object'];
  if (!Number.isInteger(body.rid) || body.rid < 1) errors.push('rid harus bilangan bulat positif');
  if (!normUid(body.uid)) errors.push('uid tidak valid (hex 4-32 digit)');
  if (body.ts !== undefined && !Number.isFinite(Number(body.ts))) errors.push('ts harus angka');
  const dev = body.device_id;
  if (dev !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(String(dev))) errors.push('device_id tidak valid');
  return errors;
}

// ── Stasiun sensor ESP1 ─────────────────────────────────────────────────────
// Kelas yang bisa dihasilkan firmware (11 kelas). Sistem hanya memilah 3, tapi
// yang lain tetap dicatat supaya laporan bisa menunjukkan kemampuan sensor.
export const COLOR_CLASSES = [
  'MERAH', 'ORANYE', 'KUNING', 'HIJAU', 'CYAN', 'BIRU',
  'UNGU', 'PINK', 'PUTIH', 'ABU-ABU', 'HITAM',
];

// Pemetaan 11 kelas → bin yang benar-benar ada di alat.
// Hanya MERAH/KUNING/BIRU yang punya lajur; sisanya masuk "Tidak dikenal"
// (artinya: tidak dipilah, bukan "sensor gagal").
export const COLOR_TO_BIN = {
  MERAH: 'Merah',
  KUNING: 'Kuning',
  BIRU: 'Biru',
  HIJAU: 'Hijau',
  HITAM: 'Hitam',
  // ORANYE/CYAN/UNGU/PINK/PUTIH/ABU-ABU tidak punya lajur → tidak dikenal
};

export function colorToBin(raw) {
  return COLOR_TO_BIN[raw] || 'Tidak dikenal';
}

// Validasi telemetri ESP1. Dipanggil collector; mengembalikan { errors, data }.
export function validateStationReading(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: ['payload harus object'], data: null };
  }

  const deviceId = body.device_id ?? 'CLARA-ESP1';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(deviceId))) errors.push('device_id tidak valid');

  const ts = Number(body.ts);
  if (!Number.isFinite(ts) || ts <= 0) errors.push('ts harus epoch milidetik');

  // ── Warna: OPSIONAL ──────────────────────────────────────────────────────
  // TCS34725 sudah dipindah ke ESP2, jadi ESP1 hanya mengirim hitungan lajur.
  // Payload yang membawa warna tetap divalidasi penuh; payload yang TIDAK
  // membawanya diterima sebagai "hitungan saja".
  //
  // Aturannya: kalau salah satu field warna muncul, ketiganya harus sah.
  // Setengah-setengah (misalnya r ada tapi color_raw tidak) tetap ditolak —
  // itu payload rusak, bukan payload tanpa warna.
  const adaWarna = ['r', 'g', 'b', 'color_raw'].some(k => body[k] !== undefined);
  let ch = [null, null, null];
  let warnaRaw = null;

  if (adaWarna) {
    // Kanál: jangan pakai Number() langsung. Number(null), Number(''), dan
    // Number([]) semuanya menghasilkan 0 — jadi payload rusak akan diterima
    // sebagai "hitam sempurna" tanpa error. Nilai 0 yang SAH juga ada, jadi
    // tipenya harus diperiksa dulu, bukan nilainya.
    for (const key of ['r', 'g', 'b']) {
      const raw = body[key];
      if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > 255) {
        errors.push(`${key} harus bilangan bulat 0-255`);
      }
    }
    ch = ['r', 'g', 'b'].map(k => body[k]);

    warnaRaw = String(body.color_raw ?? '').toUpperCase();
    if (!COLOR_CLASSES.includes(warnaRaw)) errors.push('color_raw bukan kelas yang dikenal');
  }

  if (body.exposure !== undefined) {
    const e = Number(body.exposure);
    if (!Number.isInteger(e) || e < 0 || e > 8) errors.push('exposure harus 0-8');
  }

  const counts = body.counts;
  let countsBersih = null;
  if (counts !== undefined) {
    if (!counts || typeof counts !== 'object' || Array.isArray(counts)) {
      errors.push('counts harus object');
    } else {
      // Lajur mengikuti kanal RGB (r/g/b). Nama lama (merah/kuning/biru) masih
      // diterima supaya alat yang belum di-flash ulang tidak langsung berhenti
      // mengirim data. Hasilnya SELALU objek baru berisi r/g/b saja, supaya
      // nama lama tidak ikut tersimpan ke database.
      const alias = { r: ['r', 'merah'], g: ['g', 'kuning'], b: ['b', 'biru'] };
      countsBersih = {};
      for (const [kanonik, nama] of Object.entries(alias)) {
        const isi = nama.map(n => counts[n]).find(v => v !== undefined);
        const v = Number(isi);
        if (!Number.isInteger(v) || v < 0 || v > 1e9) errors.push(`counts.${kanonik} harus bilangan bulat >= 0`);
        else countsBersih[kanonik] = v;
      }
    }
  }

  // Payload harus membawa SALAH SATU: warna atau hitungan. Tanpa keduanya
  // tidak ada yang bisa disimpan, dan menerimanya hanya akan menulis baris
  // kosong ke database.
  if (!adaWarna && countsBersih === null) {
    errors.push('payload harus membawa color_raw atau counts');
  }

  return {
    errors,
    data: errors.length ? null : {
      deviceId, ts, red: ch[0], green: ch[1], blue: ch[2],
      colorRaw: warnaRaw,
      colorBin: warnaRaw ? colorToBin(warnaRaw) : null,
      exposure: body.exposure === undefined ? null : Number(body.exposure),
      counts: countsBersih,
    },
  };
}

export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
