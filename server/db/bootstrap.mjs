// ── Bootstrap database baru CLARA ───────────────────────────────────────────
// `deploy/db/init/01-roles.sh` hanya berjalan SEKALI, saat container pertama kali
// dibuat, dan hanya untuk database `clara`. Database BARU (misalnya database
// sementara untuk tes) belum punya pemilik schema, sehingga migrasi gagal dengan
// "permission denied for schema public".
//
// Skrip ini HANYA menyerahkan kepemilikan schema public kepada role pemilik.
// Pemberian hak ke role runtime dilakukan oleh migrasi 003_grants.sql, karena
// `ALTER DEFAULT PRIVILEGES FOR ROLE x` hanya boleh dijalankan oleh x sendiri
// (atau superuser) — bukan oleh role pembuat database.
//
// Harus dijalankan dengan role yang MEMILIKI schema tersebut, yaitu role yang
// membuat database (di tes: clara_test).
//
// Pemakaian:
//   BOOTSTRAP_DATABASE_URL=postgres://clara_test:...@127.0.0.1:5432/dbname \
//   OWNER_USER=clara_owner \
//   node server/db/bootstrap.mjs
import pg from 'pg';

const url = process.env.BOOTSTRAP_DATABASE_URL;
const owner = process.env.OWNER_USER || 'clara_owner';

if (!url) {
  console.error('[bootstrap] BOOTSTRAP_DATABASE_URL belum diisi');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });

try {
  await client.connect();
  // Identifier tidak bisa diparameterkan; validasi ketat supaya tidak bisa disuntik.
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(owner)) throw new Error(`nama role tidak valid: ${owner}`);

  await client.query(`ALTER SCHEMA public OWNER TO "${owner}"`);
  await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');

  console.log(`[bootstrap] schema public diserahkan ke ${owner}`);
} catch (err) {
  console.error('[bootstrap] gagal:', err.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
