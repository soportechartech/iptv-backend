function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name} (revisá el archivo .env)`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 8090),
  host: process.env.HOST ?? '127.0.0.1',
  publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? 'http://127.0.0.1:8090').replace(/\/$/, ''),
  trustProxy: process.env.TRUST_PROXY === 'true',
  corsOrigins: (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  databaseUrl: required('DATABASE_URL'),
  redisUrl: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  jwtSecret: required('JWT_SECRET'),
  internalApiKey: required('INTERNAL_API_KEY'),
  screenTtlSeconds: Number(process.env.SCREEN_TTL_SECONDS ?? 75),
  heartbeatSeconds: 30,
  pairCodeTtlSeconds: 600,
  ticketMaxSeconds: Number(process.env.TICKET_MAX_SECONDS ?? 6 * 3600),
  mpAccessToken: process.env.MP_ACCESS_TOKEN ?? '',
  mpNotificationUrl: process.env.MP_NOTIFICATION_URL ?? '',
  mpBackUrl: process.env.MP_BACK_URL ?? '',
  // Carpeta de la netbook donde se guardan los .apk de AstralTV (se sirven en /apk/...)
  apkDir: process.env.APK_DIR ?? `${process.cwd()}/apk`,
  // Web App (/tv) deshabilitada temporalmente para cuidar recursos del servidor (poner ENABLE_WEB_TV=true para reactivar)
  enableWebTv: process.env.ENABLE_WEB_TV === 'true',
  // Sesión del panel: cierre automático tras 10 minutos de inactividad (600 s)
  staffIdleSeconds: Math.max(5, Number(process.env.STAFF_IDLE_SECONDS ?? 600)),
  // Verificador online de canales/películas/series antes de agregar (8 s para dar margen a streams on-demand)
  streamCheckTimeoutMs: Math.min(Math.max(Number(process.env.STREAM_CHECK_TIMEOUT_MS ?? 8000), 1500), 20000),
  allowPrivateStreamCheck: process.env.ALLOW_PRIVATE_STREAM_CHECK === 'true',
  // Clave gratuita de TMDB (opcional acá o configurable desde Ajustes del panel)
  tmdbApiKey: (process.env.TMDB_API_KEY ?? '').trim(),
  tmdbBaseUrl: (process.env.TMDB_BASE_URL ?? 'https://api.themoviedb.org/3').replace(/\/$/, ''),
  timezone: 'America/Argentina/Buenos_Aires',
};

if (config.jwtSecret.length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres');
if (config.internalApiKey.length < 24) throw new Error('INTERNAL_API_KEY debe tener al menos 24 caracteres');
