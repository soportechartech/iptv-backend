import { formatAR } from '../util.js';

// Mensaje listo para pegar en WhatsApp
export function buildFicha(settings, { username, password, maxScreens, expiresAt, isDemo, demoHours }) {
  const brand = settings.brand_name ?? 'TuMarca';
  const plan = isDemo ? `Demo gratis de ${demoHours} hora${demoHours > 1 ? 's' : ''}` : 'Suscripción mensual';
  const lines = [
    `📺 *${brand}* — ${plan}`,
    '',
    `👤 Usuario: *${username}*`,
    `🔑 Clave: *${password ?? '(la que te pasé)'}*`,
    `🖥️ Pantallas simultáneas: ${maxScreens}`,
    `⏰ Vence: *${formatAR(expiresAt)}*`,
    '',
    `📲 Android / TV Box / Fire TV: ${settings.apk_download_url}`,
  ];
  if (settings.downloader_code) lines.push(`   (en la app Downloader poné el código *${settings.downloader_code}*)`);
  lines.push(`📺 Smart TV Samsung / LG: entrá a ${settings.web_tv_url} y pasame los 6 números que aparecen en pantalla.`);
  return lines.join('\n');
}
