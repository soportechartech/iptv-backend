// Uso: npm run create-owner -- <usuario> <clave>
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';

const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < 10) {
  console.error('Uso: npm run create-owner -- <usuario> <clave de al menos 10 caracteres>');
  process.exit(1);
}
const hash = await bcrypt.hash(password, 10);
const r = await pool.query(
  `insert into users (username, password_hash, role) values ($1,$2,'owner')
   on conflict (username) do update set password_hash = excluded.password_hash, role = 'owner', status = 'active'
   returning id`, [username.toLowerCase(), hash]);
console.log('Owner listo:', username.toLowerCase(), r.rows[0].id);
await pool.end();
