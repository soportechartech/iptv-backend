import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../src/db.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
await pool.query('create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())');
const done = new Set((await pool.query('select version from schema_migrations')).rows.map((r) => r.version));
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  if (done.has(file)) continue;
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(fs.readFileSync(path.join(dir, file), 'utf8'));
    await client.query('insert into schema_migrations(version) values ($1)', [file]);
    await client.query('commit');
    console.log('Migración aplicada:', file);
  } catch (e) {
    await client.query('rollback');
    console.error('Falló la migración', file, e.message);
    process.exit(1);
  } finally {
    client.release();
  }
}
console.log('Base de datos al día.');
await pool.end();
