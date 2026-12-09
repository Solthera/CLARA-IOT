import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import bcrypt from 'bcryptjs';
export function createDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE, password TEXT, role TEXT);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires INTEGER);
    CREATE TABLE IF NOT EXISTS measurements (
      id INTEGER PRIMARY KEY, device_id TEXT NOT NULL, sensor_id TEXT NOT NULL,
      value REAL NOT NULL, unit TEXT NOT NULL, timestamp TEXT NOT NULL, source TEXT NOT NULL,
      UNIQUE(device_id, sensor_id, timestamp, source)
    );
    CREATE INDEX IF NOT EXISTS measurements_lookup ON measurements(source, sensor_id, timestamp);
    CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, timestamp TEXT, source TEXT, level TEXT, title TEXT, detail TEXT);
    CREATE TABLE IF NOT EXISTS cycles (id INTEGER PRIMARY KEY, timestamp TEXT, source TEXT, category TEXT, duration REAL, status TEXT);
    CREATE TABLE IF NOT EXISTS commands (id INTEGER PRIMARY KEY, timestamp TEXT, updated_at TEXT, source TEXT, user_id INTEGER REFERENCES users(id), type TEXT, payload TEXT, status TEXT, message TEXT);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
  `);
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'display_name')) db.exec("ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");
  if (!db.prepare('PRAGMA table_info(cycles)').all().some(c => c.name === 'disposition')) db.exec("ALTER TABLE cycles ADD COLUMN disposition TEXT NOT NULL DEFAULT 'sorted'");
  db.exec('CREATE TABLE IF NOT EXISTS notification_reads (user_id INTEGER REFERENCES users(id), event_id INTEGER REFERENCES events(id), PRIMARY KEY(user_id,event_id))');
  const insert = db.prepare('INSERT OR IGNORE INTO users (username,password,role) VALUES (?,?,?)');
  // Akun awal hanya dibuat kalau password diberikan lewat .env. Tanpa itu, tidak ada
  // akun default — mencegah kredensial yang diketahui publik ikut ter-deploy.
  // Cara membuat akun pertama: set ADMIN_PASSWORD di .env, jalankan sekali, lalu
  // hapus variabelnya dan ganti password lewat halaman akun.
  const seeds = [
    ['admin', 'admin', process.env.ADMIN_PASSWORD],
    ['pengamat', 'viewer', process.env.VIEWER_PASSWORD],
  ];
  for (const [name, role, pass] of seeds) {
    if (!pass) continue;
    if (!db.prepare('SELECT id FROM users WHERE username=?').get(name)) {
      insert.run(name, bcrypt.hashSync(pass, 12), role);
      console.log(`[db] akun awal "${name}" dibuat dari environment`);
    }
  }
  const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (userCount === 0) {
    console.warn('[db] PERINGATAN: belum ada akun. Set ADMIN_PASSWORD di .env lalu restart,');
    console.warn('[db] atau login akan selalu gagal. Tidak ada password default di kode.');
  }
  return db;
}
