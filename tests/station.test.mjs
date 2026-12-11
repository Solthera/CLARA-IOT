// ── Tes unit telemetri stasiun (tanpa DB, tanpa broker) ─────────────────────
// Fokus pada dua hal yang mudah salah dan mahal akibatnya:
//   1. Validasi payload (MQTT tidak punya HTTP 400; ini satu-satunya penjaga)
//   2. Pemetaan 11 kelas warna → 3 bin yang benar-benar dipilah
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateStationReading, colorToBin, COLOR_CLASSES, METRICS,
} from '../server/domain.mjs';

const dasar = { device_id: 'CLARA-ESP1', ts: 1796896766649, r: 210, g: 40, b: 55, color_raw: 'MERAH' };

describe('colorToBin', () => {
  test('tiga warna yang dipilah dipetakan ke bin yang benar', () => {
    assert.equal(colorToBin('MERAH'), 'Merah');
    assert.equal(colorToBin('KUNING'), 'Kuning');
    assert.equal(colorToBin('BIRU'), 'Biru');
  });

  test('kelas lain tidak dipilah → "Tidak dikenal", bukan dibuang', () => {
    // Sensor sanggup membedakannya, tapi alat tidak punya lajurnya.
    // Menyimpan "Tidak dikenal" lebih jujur daripada menebak ke salah satu bin.
    for (const k of ['ORANYE', 'CYAN', 'UNGU', 'PINK', 'PUTIH', 'ABU-ABU']) {
      assert.equal(colorToBin(k), 'Tidak dikenal', `gagal untuk ${k}`);
    }
  });

  test('11 kelas semuanya punya pemetaan (tidak ada yang undefined)', () => {
    for (const k of COLOR_CLASSES) {
      assert.ok(colorToBin(k), `${k} tidak terpetakan`);
    }
  });

  test('kelas tak dikenal tidak menyebabkan undefined', () => {
    assert.equal(colorToBin('NGAWUR'), 'Tidak dikenal');
  });
});

describe('validateStationReading', () => {
  test('payload normal lolos', () => {
    const { errors, data } = validateStationReading(dasar);
    assert.deepEqual(errors, []);
    assert.equal(data.colorBin, 'Merah');
    assert.equal(data.red, 210);
  });

  test('kanal harus 0-255 bilangan bulat', () => {
    for (const bad of [-1, 256, 12.5, 'abc', null]) {
      const { errors } = validateStationReading({ ...dasar, r: bad });
      assert.ok(errors.length, `r=${JSON.stringify(bad)} seharusnya ditolak`);
    }
  });

  test('color_raw harus salah satu dari 11 kelas', () => {
    assert.ok(validateStationReading({ ...dasar, color_raw: 'MERAH MUDA' }).errors.length);
    assert.ok(validateStationReading({ ...dasar, color_raw: undefined }).errors.length);
  });

  test('color_raw huruf kecil tetap diterima (dinormalkan)', () => {
    const { errors, data } = validateStationReading({ ...dasar, color_raw: 'merah' });
    assert.deepEqual(errors, []);
    assert.equal(data.colorRaw, 'MERAH');
  });

  test('ts wajib ada dan positif', () => {
    for (const bad of [0, -1, undefined, 'x']) {
      assert.ok(validateStationReading({ ...dasar, ts: bad }).errors.length, `ts=${bad} seharusnya ditolak`);
    }
  });

  test('device_id dengan karakter aneh ditolak', () => {
    assert.ok(validateStationReading({ ...dasar, device_id: 'esp1/../x' }).errors.length);
    assert.ok(validateStationReading({ ...dasar, device_id: 'a b' }).errors.length);
  });

  test('counts opsional, tapi kalau ada harus tiga lajur valid', () => {
    assert.deepEqual(validateStationReading({ ...dasar, counts: { r: 1, g: 2, b: 3 } }).errors, []);
    assert.ok(validateStationReading({ ...dasar, counts: { r: -1, g: 2, b: 3 } }).errors.length);
    assert.ok(validateStationReading({ ...dasar, counts: { r: 1 } }).errors.length, 'g/b hilang');
    assert.ok(validateStationReading({ ...dasar, counts: [] }).errors.length);
  });

  test('nama lajur lama masih diterima dan dinormalkan ke r/g/b', () => {
    // Alat yang belum di-flash ulang masih mengirim counts.merah/kuning/biru.
    // Menolaknya berarti telemetri mati sampai firmware baru dipasang, padahal
    // yang berubah hanya nama lajur, bukan pin maupun arti datanya.
    const lama = validateStationReading({ ...dasar, counts: { merah: 4, kuning: 5, biru: 6 } });
    assert.deepEqual(lama.errors, []);
    assert.deepEqual(lama.data.counts, { r: 4, g: 5, b: 6 });
  });

  test('payload bukan object ditolak', () => {
    for (const bad of [null, [], 'x', 42]) {
      assert.ok(validateStationReading(bad).errors.length, `${JSON.stringify(bad)} seharusnya ditolak`);
    }
  });

  // ── Telemetri tanpa warna ────────────────────────────────────────────────
  // TCS34725 pindah ke ESP2, jadi ESP1 hanya mengirim hitungan lajur. Kalau
  // validasi masih mewajibkan color_raw, SELURUH telemetri ESP1 akan ditolak
  // dan dashboard terlihat mati padahal alatnya bekerja.
  describe('telemetri hitungan saja (tanpa warna)', () => {
    const lajurSaja = { device_id: 'CLARA-ESP1', ts: 1796950000000, counts: { r: 9, g: 0, b: 9 } };

    test('payload counts-only diterima', () => {
      const { errors, data } = validateStationReading(lajurSaja);
      assert.deepEqual(errors, [], 'payload lajur saja harus lolos');
      assert.deepEqual(data.counts, { r: 9, g: 0, b: 9 });
      assert.equal(data.colorRaw, null, 'tidak ada warna -> null, bukan string kosong');
      assert.equal(data.colorBin, null);
    });

    test('counts-only tetap divalidasi angkanya', () => {
      assert.ok(validateStationReading({ ...lajurSaja, counts: { r: -1, g: 0, b: 0 } }).errors.length);
      assert.ok(validateStationReading({ ...lajurSaja, counts: { r: 1 } }).errors.length);
    });

    test('payload tanpa warna DAN tanpa counts ditolak', () => {
      // Menerimanya berarti menulis baris kosong ke database.
      const { errors } = validateStationReading({ device_id: 'CLARA-ESP1', ts: 1796950000000 });
      assert.ok(errors.length, 'payload kosong harus ditolak');
    });

    test('warna setengah-setengah tetap ditolak', () => {
      // r ada tapi color_raw tidak = payload rusak, bukan "tanpa warna".
      // Kalau ini diterima, deteksi akan tercatat dengan kelas kosong.
      const { errors } = validateStationReading({ ...lajurSaja, r: 10, g: 20, b: 30 });
      assert.ok(errors.length, 'r/g/b tanpa color_raw harus ditolak');
    });

    test('payload warna lengkap tetap berjalan seperti biasa', () => {
      const { errors, data } = validateStationReading(dasar);
      assert.deepEqual(errors, []);
      assert.equal(data.colorBin, 'Merah');
    });
  });
});

describe('metrik penghitung lajur', () => {
  test('tiga metrik count_* terdaftar dengan satuan count', () => {
    for (const k of ['count_r', 'count_g', 'count_b']) {
      assert.ok(METRICS[k], `${k} tidak terdaftar di METRICS`);
      assert.equal(METRICS[k].unit, 'count');
    }
  });

  test('batas atas cukup untuk sesi panjang', () => {
    // 4 jam pada 1 objek/detik = 14.400; batas 1e9 jauh di atasnya.
    assert.ok(METRICS.count_r.max >= 14400 * 10);
  });
});

// ── Parsing perintah reset per-lajur ────────────────────────────────────────
// Ini replika logika di firmware/esp1/esp1.ino. Diuji di sisi Node karena
// bug di sini menghapus data di perangkat dan tidak bisa dibatalkan.
// Kasus paling berbahaya: payload menyebut lane yang TIDAK dikenali. Versi
// pertama menganggapnya "semua" — artinya salah ketik menghapus tiga lajur.
function laneYangDireset(payload) {
  const adaField = payload.indexOf('"lane"') >= 0;
  if (payload.indexOf('"lane":"r"') >= 0) return ['r'];
  if (payload.indexOf('"lane":"g"') >= 0) return ['g'];
  if (payload.indexOf('"lane":"b"') >= 0) return ['b'];
  if (payload.indexOf('"lane":"all"') >= 0) return ['r', 'g', 'b'];
  return adaField ? [] : ['r', 'g', 'b']; // [] = dibatalkan
}

describe('reset per-lajur di firmware', () => {
  test('lane tunggal hanya mereset lajurnya sendiri', () => {
    assert.deepEqual(laneYangDireset('{"cmd":"reset","lane":"r"}'), ['r']);
    assert.deepEqual(laneYangDireset('{"cmd":"reset","lane":"g"}'), ['g']);
    assert.deepEqual(laneYangDireset('{"cmd":"reset","lane":"b"}'), ['b']);
  });

  test('"all" mereset ketiganya', () => {
    assert.deepEqual(laneYangDireset('{"cmd":"reset","lane":"all"}'), ['r', 'g', 'b']);
  });

  test('tanpa field lane tetap mereset semua (skrip lama)', () => {
    assert.deepEqual(laneYangDireset('{"cmd":"reset"}'), ['r', 'g', 'b']);
  });

  test('lane tidak dikenali DIBATALKAN, bukan dianggap semua', () => {
    // Inilah bug yang membuat "reset R" menghapus semuanya.
    for (const bad of ['{"lane":"R"}', '{"lane":"x"}', '{"lane":""}', '{"lane":null}']) {
      assert.deepEqual(laneYangDireset(bad), [], `${bad} seharusnya dibatalkan`);
    }
  });
});

// ── Kapan firmware mengirim telemetri ───────────────────────────────────────
// Replika keputusan di taskSensor(). Salah di sini berarti data tidak terkirim
// (layar terasa macet) atau terkirim terlalu sering (boros kuota hotspot).
//
// ESP1 tidak lagi membaca warna (TCS34725 pindah ke ESP2), jadi pemicunya
// tinggal tiga: kiriman pertama, hitungan lajur berubah, dan heartbeat.
function harusKirim({ hitungKini, hitungLalu, msSejakBeat, pertama = false }) {
  const lajurBerubah = hitungKini.some((v, i) => v !== hitungLalu[i]);
  const heartbeat = msSejakBeat >= 10000;
  return pertama || lajurBerubah || heartbeat;
}

const basis = { hitungKini: [5,0,9], hitungLalu: [5,0,9], msSejakBeat: 1500 };

describe('pemicu kirim telemetri', () => {
  test('diam total tidak mengirim (menunggu heartbeat)', () => {
    assert.equal(harusKirim(basis), false);
  });

  test('hitungan lajur berubah langsung mengirim', () => {
    // Objek lewat lajur mana pun langsung terkirim, tidak menunggu heartbeat.
    assert.equal(harusKirim({ ...basis, hitungKini: [6,0,9] }), true);
    assert.equal(harusKirim({ ...basis, hitungKini: [5,1,9] }), true);
    assert.equal(harusKirim({ ...basis, hitungKini: [5,0,10] }), true);
  });

  test('heartbeat 10 detik tetap mengirim walau tidak ada perubahan', () => {
    assert.equal(harusKirim({ ...basis, msSejakBeat: 10000 }), true);
    assert.equal(harusKirim({ ...basis, msSejakBeat: 9999 }), false);
  });

  test('kiriman pertama selalu dikirim', () => {
    assert.equal(harusKirim({ ...basis, hitungKini: [0,0,0], hitungLalu: [0,0,0], pertama: true }), true);
  });

  test('laju maksimum dibatasi BACA_LAJUR_MS, bukan per objek', () => {
    // 100 objek dalam 1,5 detik tetap menghasilkan 1 kiriman, karena kiriman
    // hanya dipicu sekali per putaran loop (1,5 detik).
    const banyak = { ...basis, hitungKini: [105,0,9], hitungLalu: [5,0,9] };
    assert.equal(harusKirim(banyak), true);
    // Setelah terkirim, hitungLalu disamakan -> putaran berikutnya diam.
    const setelah = { ...banyak, hitungLalu: [105,0,9] };
    assert.equal(harusKirim(setelah), false);
  });
});
