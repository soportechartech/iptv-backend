// Publica una versión nueva del APK de AstralTV en la netbook:
//   1) copia el .apk a APK_DIR (queda en https://<tu-dominio>/apk/AstralTV.apk y /apk/AstralTV-<versión>.apk)
//   2) la registra en app_versions → las apps instaladas la ofrecen sola (actualización OTA)
//
// Uso:
//   npm run publicar-apk -- --github                       (baja el APK de la última Release de GitHub)
//   npm run publicar-apk -- /ruta/AstralTV-1.0.12.apk      (un archivo que ya tenés)
// Opciones: --notas "Qué cambió"   --obligatoria   --version-code 12
//
// Para --github hace falta en el .env: GITHUB_TOKEN (token de solo lectura del repo) y opcional GITHUB_REPO.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const flag = (name) => args.includes(name);
const fail = (msg) => { console.error('✗ ' + msg); process.exit(1); };

let file = args.find((a, i) => !a.startsWith('--') && !['--notas', '--version-code'].includes(args[i - 1]));
let notes = opt('--notas') ?? null;

if (flag('--github')) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO ?? 'soportechartech/iptv-backend';
  if (!token) fail('Falta GITHUB_TOKEN en el .env (token de GitHub con permiso de lectura del repo)');
  const headers = { Authorization: `Bearer ${token}`, 'User-Agent': 'astraltv-publicar-apk', Accept: 'application/vnd.github+json' };
  const rel = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers });
  if (!rel.ok) fail(`GitHub respondió ${rel.status} al buscar la última Release de ${repo}`);
  const release = await rel.json();
  const asset = release.assets?.find((a) => a.name.endsWith('.apk'));
  if (!asset) fail(`La Release ${release.tag_name} no tiene un .apk`);
  console.log(`↓ Bajando ${asset.name} (${(asset.size / 1e6).toFixed(1)} MB) de la Release ${release.tag_name}…`);
  const dl = await fetch(asset.url, { headers: { ...headers, Accept: 'application/octet-stream' } });
  if (!dl.ok) fail(`No se pudo descargar el APK (${dl.status})`);
  file = path.join('/tmp', asset.name);
  await fs.writeFile(file, Buffer.from(await dl.arrayBuffer()));
  notes ??= release.body?.split('\n').find((l) => l.trim())?.slice(0, 300) ?? null;
}

if (!file) fail('Indicá el archivo .apk o usá --github');
const st = await fs.stat(file).catch(() => null);
if (!st?.isFile()) fail(`No existe el archivo ${file}`);

// La versión sale del nombre que pone GitHub Actions: AstralTV-1.0.<n>.apk → versionCode n
const m = path.basename(file).match(/(\d+)\.(\d+)\.(\d+)/);
const versionCode = Number(opt('--version-code') ?? m?.[3]);
const versionName = m ? `${m[1]}.${m[2]}.${m[3]}` : `1.0.${versionCode}`;
if (!Number.isInteger(versionCode) || versionCode < 1) fail('No pude sacar el número de versión del nombre; usá --version-code N');

const dir = path.resolve(config.apkDir);
await fs.mkdir(dir, { recursive: true });
const versioned = `AstralTV-${versionName}.apk`;
await fs.copyFile(file, path.join(dir, versioned));
await fs.copyFile(file, path.join(dir, 'AstralTV.apk'));

const apkUrl = `${config.publicBaseUrl}/apk/${versioned}`;
await pool.query(
  `insert into app_versions (version_code, version_name, apk_url, notes, mandatory) values ($1,$2,$3,$4,$5)
   on conflict (version_code) do update set version_name=excluded.version_name, apk_url=excluded.apk_url, notes=excluded.notes, mandatory=excluded.mandatory`,
  [versionCode, versionName, apkUrl, notes, flag('--obligatoria')]);
await pool.end();

console.log(`✓ AstralTV ${versionName} (código ${versionCode}) publicada`);
console.log(`  Descarga fija para la ficha: ${config.publicBaseUrl}/apk/AstralTV.apk`);
console.log('  Las apps instaladas la van a ofrecer al abrirse.');
