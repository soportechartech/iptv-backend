// CAPTCHA visual propio en SVG (100% local, gratis, sin terceros, compatible con CSP script-src 'self').
// Cada desafío vive en Redis por 3 minutos y es de UN SOLO USO (se elimina al verificar para evitar ataques de repetición).
import crypto from 'node:crypto';
import { redis } from '../redis.js';
import { HttpError } from '../errors.js';
import { randomToken, safeEqual } from '../util.js';

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CAPTCHA_LEN = 5;
const CAPTCHA_TTL_S = 180;
const keyOf = (id) => `captcha:${id}`;

function randInt(min, max) {
  return crypto.randomInt(min, max + 1);
}

function buildCaptchaSvg(code) {
  const W = 210;
  const H = 64;
  const lines = [];
  for (let i = 0; i < 6; i++) {
    const x1 = randInt(0, 40);
    const y1 = randInt(6, H - 6);
    const cx = randInt(60, 150);
    const cy = randInt(2, H - 2);
    const x2 = randInt(W - 40, W);
    const y2 = randInt(6, H - 6);
    const col = i % 2 === 0 ? '#5A00CC' : '#8A2BFF';
    const op = (0.35 + (i % 3) * 0.12).toFixed(2);
    lines.push(`<path d="M${x1},${y1} Q${cx},${cy} ${x2},${y2}" fill="none" stroke="${col}" stroke-width="${randInt(1, 2)}" stroke-opacity="${op}"/>`);
  }

  const dots = [];
  for (let i = 0; i < 28; i++) {
    const cx = randInt(4, W - 4);
    const cy = randInt(4, H - 4);
    const r = (0.8 + (i % 3) * 0.5).toFixed(1);
    const col = i % 3 === 0 ? '#c490ff' : '#8A2BFF';
    dots.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}" fill-opacity="0.38"/>`);
  }

  const chars = [];
  const fills = ['#FFFFFF', '#F3E8FF', '#DFC2FF', '#FFFFFF', '#EDE0FF'];
  const step = Math.floor((W - 36) / code.length);
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const x = 22 + i * step + randInt(-3, 3);
    const y = randInt(40, 48);
    const rot = randInt(-16, 16);
    const size = randInt(27, 33);
    const fill = fills[i % fills.length];
    const family = i % 2 === 0 ? 'ui-monospace,monospace' : 'system-ui,sans-serif';
    chars.push(
      `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="800" font-family="${family}" transform="rotate(${rot} ${x} ${y})" stroke="#5A00CC" stroke-width="0.7" paint-order="stroke">${ch}</text>`,
    );
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Código de verificación">`,
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0a0514"/><stop offset="100%" stop-color="#1b0d33"/></linearGradient></defs>',
    `<rect width="${W}" height="${H}" rx="8" fill="url(#bg)"/>`,
    ...dots,
    ...lines,
    ...chars,
    '</svg>',
  ].join('');
  return 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');
}

/** Genera un nuevo CAPTCHA visual de un solo uso y guarda su respuesta en Redis. */
export async function createCaptcha() {
  let code = '';
  for (let i = 0; i < CAPTCHA_LEN; i++) code += ALPHABET[crypto.randomInt(ALPHABET.length)];
  const captchaId = randomToken(16);
  await redis.set(keyOf(captchaId), code, 'EX', CAPTCHA_TTL_S);
  return { captchaId, image: buildCaptchaSvg(code), expiresIn: CAPTCHA_TTL_S };
}

/** Verifica y consume (un solo uso) el CAPTCHA. Falla si falta, venció o es incorrecto. */
export async function verifyCaptcha(captchaId, answer) {
  const id = String(captchaId ?? '').trim();
  const ans = String(answer ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (!id || !ans) {
    throw new HttpError(400, 'captcha_required', 'Completá el código de verificación de la imagen');
  }
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(id)) {
    throw new HttpError(400, 'captcha_invalid', 'Código de verificación inválido. Actualizá la imagen e intentá de nuevo');
  }

  const k = keyOf(id);
  let expected = null;
  try {
    expected = await redis.call('GETDEL', k);
  } catch {
    expected = await redis.get(k);
    if (expected) await redis.del(k);
  }
  if (!expected) {
    throw new HttpError(400, 'captcha_expired', 'El código de verificación venció o ya se usó. Probá con el nuevo código');
  }
  if (!safeEqual(ans, String(expected))) {
    throw new HttpError(400, 'captcha_invalid', 'Código de verificación incorrecto. Probá con el nuevo código');
  }
  return true;
}
