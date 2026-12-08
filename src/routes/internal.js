import os from 'node:os';
import fs from 'node:fs/promises';
import { q } from '../db.js';
import { redis } from '../redis.js';
import { internal } from '../auth.js';
import { processPayment } from '../services/payments.js';
import { searchRecentPayments } from '../services/mercadopago.js';
import { getSettings } from '../services/settings.js';
import { buildSummary } from '../services/summary.js';

// Endpoints para los workflows de Sim (header X-Internal-Key)
export default async function internalRoutes(app) {
  app.addHook('preHandler', internal);

  // Sim ya consultó el pago en la API de Mercado Pago y manda los datos verificados
  app.post('/api/internal/mp/payment', async (req) => processPayment(req.body ?? {}));

  // Conciliación: reprocesa los pagos de los últimos días (idempotente). Cubre avisos perdidos con la netbook apagada.
  app.post('/api/internal/mp/reconcile', async (req) => {
    const payments = await searchRecentPayments(Number(req.body?.hours ?? 72));
    const results = [];
    for (const p of payments) {
      if (!['approved', 'refunded', 'charged_back'].includes(p.status)) continue;
      const r = await processPayment({ paymentId: p.id, status: p.status, externalReference: p.external_reference, transactionAmount: p.transaction_amount, currencyId: p.currency_id });
      if (r.action !== 'ignored' && r.action !== 'duplicate') results.push({ paymentId: p.id, ...r });
    }
    return { checked: payments.length, applied: results };
  });

  // Resumen diario para el Owner
  app.get('/api/internal/summary', async () => buildSummary());

  // Salud de la netbook
  app.get('/api/internal/health', async () => {
    const t0 = Date.now();
    await q('select 1');
    const dbMs = Date.now() - t0;
    const t1 = Date.now();
    await redis.ping();
    const redisMs = Date.now() - t1;
    let disk = null;
    try { const st = await fs.statfs('/'); disk = { freeGb: +(st.bavail * st.bsize / 1e9).toFixed(1), totalGb: +(st.blocks * st.bsize / 1e9).toFixed(1) }; } catch {}
    return {
      ok: true, uptimeHours: +(process.uptime() / 3600).toFixed(1), dbMs, redisMs,
      load1m: os.loadavg()[0], memFreeMb: Math.round(os.freemem() / 1e6), memTotalMb: Math.round(os.totalmem() / 1e6), disk,
    };
  });
}
