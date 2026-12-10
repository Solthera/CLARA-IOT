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
};
export const SERVO_NAMES = ['Dasar', 'Bahu', 'Siku', 'Rotasi pergelangan', 'Tekuk pergelangan', 'Capit'];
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
  if (!['start', 'stop', 'mode', 'servo', 'diagnostic'].includes(type)) return 'Unknown command type';
  if (type === 'start' && state.mode !== 'auto') return 'Activate Autonomous mode first';
  if (type === 'start' && state.running) return 'Sorting is already running';
  if (['servo', 'diagnostic'].includes(type)) {
    if (state.running || state.mode !== 'manual') return 'Stop sorting and activate Manual mode first';
    if (!Number.isInteger(payload.channel) || ![0, 2, 4, 6, 8, 10].includes(payload.channel)) return 'Invalid servo channel';
    if (type === 'servo' && (!Number.isFinite(payload.angle) || payload.angle < 0 || payload.angle > 180)) return 'Angle must be between 0 and 180 degrees';
  }
  if (type === 'mode' && !['manual', 'auto', 'gamepad'].includes(payload.mode)) return 'Invalid control mode';
  if (type === 'mode' && state.running) return 'Stop the robot before switching modes';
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

export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
