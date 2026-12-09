// ── Runner migrasi CLARA ────────────────────────────────────────────────────
// Idempoten: setiap file *.sql di migrations/ dijalankan sekali, dicatat di
// tabel schema_migrations.
//
// Pemakaian:
//   node server/db/migrate.mjs            # jalankan migrasi yang belum ada
//   node server/db/migrate.mjs --status    # tampilkan status
//
// Memakai MIGRATION_DATABASE_URL (role pemilik schema), bukan DATABASE_URL.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, MIGRATE_URL } from './pool.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, 'migrations');

const statusOnly = process.argv.includes('--status');
const pool = createPool(MIGRATE_URL, 2, 'migrate');

try {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const applied = new Set(
      (await client.query('SELECT name FROM schema_migrations')).rows.map(r => r.name)
    );
    const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();

    if (statusOnly) {
      for (const f of files) console.log(`${applied.has(f) ? '[x]' : '[ ]'} ${f}`);
      process.exit(0);
    }

    let count = 0;
    for (const file of files) {
      if (applied.has(file)) { console.log(`= ${file} (sudah diterapkan)`); continue; }
      const sql = readFileSync(path.join(dir, file), 'utf8');
      console.log(`→ ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        count++;
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`✗ ${file} gagal: ${err.message}`);
        throw err;
      }
    }
    console.log(count ? `✓ ${count} migrasi diterapkan` : '✓ tidak ada migrasi baru');
  } finally {
    client.release();
  }
} catch (err) {
  console.error('[migrate] gagal:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
