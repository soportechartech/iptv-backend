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

export function buildFicha(settings, { username, password, maxScreens, expiresAt, isDemo, demoHours }) {
  const brand = settings.brand_name ?? 'AstralTV';
  const plan = isDemo ? `Demo gratis de ${demoHours} hora${demoHours > 1 ? 's' : ''}` : 'Suscripción mensual';
  const lines = [
    `📺 *${brand}* — ${plan}`,
    '',
    `👤 Usuario: *${username}*`,
    `🔑 Clave: *${password ?? '(la que te pasé)'}*`,
    `🖥️ Pantallas simultáneas: ${maxScreens}`,
    `⏰ Vence: *${formatAR(expiresAt)}*`,
    '',
    `📲 Android / TV Box / Fire TV: ${apkUrl(settings)}`,
  ];
  if (settings.downloader_code) lines.push(`   (en la app Downloader poné el código *${settings.downloader_code}*)`);
  lines.push(`📺 Smart TV Samsung / LG: entrá a ${webTvUrl(settings)} y pasame los 6 números que aparecen en pantalla.`);
  return lines.join('\n');
}
