// ── Tes unit RFID (tanpa DB, tanpa broker) ──────────────────────────────────
// Menguji fungsi murni di server/domain.mjs. Ini yang menjaga agar aturan
// keputusan tidak berubah tanpa ketahuan saat kode lain diubah.
//
// Kenapa dipisah dari integration.test.mjs: tes ini harus selalu jalan,
// bahkan di mesin tanpa Postgres dan tanpa MQTT.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { normUid, prettyUid, decideTap, validateRfidPayload } from '../server/domain.mjs';

describe('normUid', () => {
  test('menerima format firmware ESP1 (AA:BB:CC:DD)', () => {
    assert.equal(normUid('AA:BB:CC:DD'), 'AABBCCDD');
  });

  test('menyeragamkan huruf kecil, tanda hubung, dan spasi', () => {
    for (const input of ['aa:bb:cc:dd', 'AA-BB-CC-DD', 'aabbccdd', ' AA BB CC DD ']) {
      assert.equal(normUid(input), 'AABBCCDD', `gagal untuk "${input}"`);
    }
  });

  test('menerima UID 7 byte (MIFARE Ultralight, umum di kartu kampus)', () => {
    assert.equal(normUid('04:A2:1B:CC:DD:EE:FF'), '04A21BCCDDEEFF');
  });

  test('menolak yang tidak valid', () => {
    for (const bad of [null, undefined, '', 'ZZ', 'abc', 'AABBCCD', 'x'.repeat(40)]) {
      assert.equal(normUid(bad), null, `seharusnya null untuk ${JSON.stringify(bad)}`);
    }
  });

  test('menolak panjang ganjil (bukan byte utuh)', () => {
    assert.equal(normUid('AABBC'), null);
  });
});

describe('prettyUid', () => {
  test('menyisipkan titik dua tiap byte', () => {
    assert.equal(prettyUid('AABBCCDD'), 'AA:BB:CC:DD');
    assert.equal(prettyUid('04A21BCCDDEEFF'), '04:A2:1B:CC:DD:EE:FF');
  });

  test('round-trip dengan normUid', () => {
    const raw = normUid('aa:bb:cc:dd');
    assert.equal(normUid(prettyUid(raw)), raw);
  });
});

describe('decideTap', () => {
  test('kartu tidak ada → unknown', () => {
    assert.deepEqual(decideTap(null), { result: 'unknown', label: '' });
  });

  test('kartu nonaktif → inactive (bukan unknown, karena kartunya dikenal)', () => {
    assert.deepEqual(decideTap({ active: false, label: 'Budi' }), { result: 'inactive', label: 'Budi' });
  });

  test('kartu aktif → granted', () => {
    assert.deepEqual(decideTap({ active: true, label: 'Farel' }), { result: 'granted', label: 'Farel' });
  });

  test('label kosong tetap aman', () => {
    assert.deepEqual(decideTap({ active: true, label: '' }), { result: 'granted', label: '' });
  });
});

describe('validateRfidPayload', () => {
  const valid = { rid: 1, uid: 'AA:BB:CC:DD' };

  test('payload normal lolos', () => {
    assert.deepEqual(validateRfidPayload(valid), []);
  });

  test('rid wajib bilangan bulat positif', () => {
    for (const rid of [0, -1, 1.5, '1', null, undefined]) {
      assert.ok(validateRfidPayload({ ...valid, rid }).length > 0, `rid=${JSON.stringify(rid)} seharusnya ditolak`);
    }
  });

  test('uid wajib valid', () => {
    assert.ok(validateRfidPayload({ ...valid, uid: 'ZZ' }).length > 0);
    assert.ok(validateRfidPayload({ ...valid, uid: undefined }).length > 0);
  });

  test('device_id yang aneh ditolak (mencegah injeksi ke nama topik/log)', () => {
    assert.ok(validateRfidPayload({ ...valid, device_id: 'esp1/../../x' }).length > 0);
    assert.ok(validateRfidPayload({ ...valid, device_id: 'a b' }).length > 0);
    assert.deepEqual(validateRfidPayload({ ...valid, device_id: 'CLARA-ESP1' }), []);
  });

  test('payload bukan object ditolak', () => {
    for (const bad of [null, [], 'x', 42]) {
      assert.ok(validateRfidPayload(bad).length > 0, `${JSON.stringify(bad)} seharusnya ditolak`);
    }
  });
});
