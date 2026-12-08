import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { randomToken } from '../util.js';

const API = 'https://api.mercadopago.com';

export const buildExternalReference = (packId, resellerId) => `pack:${packId}:res:${resellerId}:${randomToken(6)}`;
export function parseExternalReference(ref) {
  const m = /^pack:([0-9a-f-]{36}):res:([0-9a-f-]{36}):[A-Za-z0-9_-]+$/.exec(String(ref ?? ''));
  return m ? { packId: m[1], resellerId: m[2] } : null;
}

async function mp(path, init = {}) {
  if (!config.mpAccessToken) throw new HttpError(503, 'mp_not_configured', 'Mercado Pago no está configurado (MP_ACCESS_TOKEN)');
  const res = await fetch(API + path, {
    ...init,
    headers: { Authorization: `Bearer ${config.mpAccessToken}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, 'mp_error', `Mercado Pago respondió ${res.status}: ${body.message ?? 'error'}`);
  return body;
}

export async function createPackCheckout({ pack, reseller, brand }) {
  const externalReference = buildExternalReference(pack.id, reseller.id);
  const pref = await mp('/checkout/preferences', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': externalReference },
    body: JSON.stringify({
      items: [{ id: pack.id, title: `${brand} · ${pack.name} (${pack.credits} créditos)`, quantity: 1, unit_price: Number(pack.price_ars), currency_id: 'ARS' }],
      external_reference: externalReference,
      notification_url: config.mpNotificationUrl || undefined,
      back_urls: config.mpBackUrl ? { success: config.mpBackUrl, pending: config.mpBackUrl, failure: config.mpBackUrl } : undefined,
      auto_return: config.mpBackUrl ? 'approved' : undefined,
      metadata: { reseller_id: reseller.id, pack_id: pack.id },
    }),
  });
  return { checkoutUrl: pref.init_point, preferenceId: pref.id, externalReference };
}

// Pagos aprobados de las últimas N horas (para conciliar si algún aviso se perdió con la netbook apagada)
export async function searchRecentPayments(hours = 72) {
  const params = new URLSearchParams({ sort: 'date_created', criteria: 'desc', range: 'date_created', begin_date: `NOW-${Math.ceil(hours / 24)}DAYS`, end_date: 'NOW', limit: '100' });
  const body = await mp(`/v1/payments/search?${params}`);
  return body.results ?? [];
}
