import { formatAR } from '../util.js';
import { config } from '../config.js';

// Mensaje listo para pegar en WhatsApp
// Si la Web App TV sigue con el link de ejemplo, se usa la del propio servidor (/tv)
export function webTvUrl(settings) {
  const v = settings.web_tv_url;
  return !v || /tumarca\.com/i.test(v) ? `${config.publicBaseUrl}/tv` : v;
}

// Igual para el APK: si sigue el link de ejemplo, se usa el que sirve la netbook (/apk/AstralTV.apk)
export function apkUrl(settings) {
  const v = settings.apk_download_url;
  return !v || /tumarca\.com/i.test(v) ? `${config.publicBaseUrl}/apk/AstralTV.apk` : v;
}

export const DEFAULT_WHATSAPP_TEMPLATE = [
  '📺 *{marca}* — {plan}',
  '',
  '👤 Usuario: *{usuario}*',
  '🔑 Clave: *{clave}*',
  '🖥️ Pantallas simultáneas: {pantallas}',
  '⏰ Vence: *{vencimiento}*',
  '',
  '📲 Descargá la app (Android / TV Box / Fire TV):',
  '{apk_url}',
  '🔢 Código Downloader: *{downloader_code}*',
].join('\n');

export function buildFicha(settings, { username, password, maxScreens, expiresAt, isDemo, demoHours }) {
  const vars = {
    marca: settings.brand_name ?? 'AstralTV',
    plan: isDemo ? `Demo gratis de ${demoHours} hora${demoHours > 1 ? 's' : ''}` : 'Suscripción mensual',
    usuario: username ?? '',
    clave: password ?? '(la que te pasé)',
    pantallas: String(maxScreens ?? 1),
    vencimiento: formatAR(expiresAt),
    apk_url: apkUrl(settings),
    downloader_code: String(settings.downloader_code ?? '').trim(),
    activar_url: `${config.publicBaseUrl}/activar`,
    web_tv_url: webTvUrl(settings),
  };
  const tpl = String(settings.whatsapp_template ?? '').trim() || DEFAULT_WHATSAPP_TEMPLATE;
  const out = [];
  for (const line of tpl.split(/\r?\n/)) {
    if (line.includes('{downloader_code}') && !vars.downloader_code) continue;
    out.push(line.replace(/\{([a-z_]+)\}/g, (m, k) => (k in vars ? vars[k] : m)));
  }
  return out.join('\n').trim();
}
