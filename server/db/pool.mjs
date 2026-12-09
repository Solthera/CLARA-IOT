// ── Pool Postgres CLARA ──────────────────────────────────────────────────────
// Dua pool, sengaja terpisah:
//   app     → role tanpa hak DDL, dipakai backend saat melayani request
//   migrate → role pemilik schema, hanya dipakai runner migrasi
//
// Kenapa tidak satu pool: kalau kode aplikasi memakai role yang bisa DDL,
// satu bug/SQL-injection bisa menghapus tabel. Dengan dipisah, aplikasi hanya
// bisa DML.
import pg from 'pg';

const { Pool } = pg;

// ── Parser tipe ────────────────────────────────────────────────────────────
// pg mengembalikan BIGINT (int8, OID 20) sebagai STRING untuk menghindari
// kehilangan presisi di atas 2^53. Semua id kita adalah BIGSERIAL yang jauh
// di bawah batas itu, sementara frontend memperlakukan id sebagai number
// (dan backend memakai Number.isInteger untuk validasi). Tanpa parser ini,
// `{"id":"1"}` membuat Number.isInteger gagal dan perbandingan id meleset.
pg.types.setTypeParser(20, value => (value === null ? null : Number(value)));
// NUMERIC (OID 1700) juga string; skema kita memakai DOUBLE PRECISION, tapi
// jaga-jaga untuk query agregat yang menghasilkan numeric.
pg.types.setTypeParser(1700, value => (value === null ? null : Number(value)));

// Angka epoch Postgres (ms) → Date. pg sudah mengembalikan Date untuk TIMESTAMPTZ,
// jadi tidak perlu parser khusus. Tapi NUMERIC dikembalikan sebagai string;
// kita pakai DOUBLE PRECISION di skema, jadi float tetap float.

export const APP_URL = process.env.DATABASE_URL || '';
export const MIGRATE_URL = process.env.MIGRATION_DATABASE_URL || APP_URL;

if (!APP_URL) {
  console.error('[db] DATABASE_URL belum diisi. Contoh:');
  console.error('[db]   postgres://clara_app:PASSWORD@127.0.0.1:5432/clara');
  process.exit(1);
}

export function createPool(connectionString, max = 10, label = 'app') {
  const pool = new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: `clara-${label}`,
  });
  pool.on('error', err => console.error(`[db:${label}] idle client error:`, err.message));
  return pool;
}

/** Helper: satu query, kembalikan rows. */
export const query = (pool, text, params) => pool.query(text, params).then(r => r.rows);

/** Helper: satu baris atau null. */
export const one = async (pool, text, params) => (await pool.query(text, params)).rows[0] ?? null;

/** Helper: satu nilai kolom pertama, atau null. */
export const scalar = async (pool, text, params) => {
  const row = (await pool.query(text, params)).rows[0];
  return row ? Object.values(row)[0] : null;
};

/** Helper: jalankan beberapa statement dalam satu transaksi. */
export async function tx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/** Konversi Date/ISO/epoch-ms ke Date yang aman untuk pg. */
export const ts = value => {
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date() : d;
};
