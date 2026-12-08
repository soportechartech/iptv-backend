import { q, tx } from '../db.js';
import { HttpError } from '../errors.js';
import { adjustCredits } from './credits.js';
import { parseExternalReference } from './mercadopago.js';

/** Aplica un pago de Mercado Pago ya verificado contra la API de MP. Idempotente por paymentId. */
export async function processPayment({ paymentId, status, externalReference, transactionAmount, currencyId }) {
  if (!paymentId) throw new HttpError(400, 'missing_payment_id', 'Falta paymentId');
  const ref = parseExternalReference(externalReference);
  if (!ref) return { action: 'ignored', reason: 'El pago no corresponde a un pack de créditos' };
  const id = String(paymentId);

  if (status === 'approved') {
    const pack = (await q('select * from credit_packs where id=$1', [ref.packId])).rows[0];
    if (!pack) return { action: 'rejected', reason: 'Pack inexistente' };
    if ((currencyId ?? 'ARS') !== 'ARS' || Number(transactionAmount) + 0.01 < Number(pack.price_ars)) {
      return { action: 'rejected', reason: `Monto ${transactionAmount} ${currencyId} no coincide con el pack (${pack.price_ars} ARS)` };
    }
    const r = await tx((c) => adjustCredits(c, {
      resellerId: ref.resellerId, amount: pack.credits, source: 'mercadopago', externalRef: `mp:${id}`,
      note: `${pack.name} · Mercado Pago #${id} · $${transactionAmount}`,
    }));
    return { action: r.duplicate ? 'duplicate' : 'credited', resellerId: ref.resellerId, credits: pack.credits, balance: r.balance };
  }

  if (status === 'refunded' || status === 'charged_back') {
    const orig = (await q('select amount from credit_ledger where external_ref=$1', [`mp:${id}`])).rows[0];
    if (!orig) return { action: 'ignored', reason: 'Nunca se acreditó este pago' };
    const r = await tx((c) => adjustCredits(c, {
      resellerId: ref.resellerId, amount: -orig.amount, source: 'mp_refund', externalRef: `mp-refund:${id}`, allowNegative: true,
      note: `${status === 'refunded' ? 'Devolución' : 'Contracargo'} Mercado Pago #${id}`,
    }));
    return { action: r.duplicate ? 'duplicate' : 'debited', resellerId: ref.resellerId, credits: -orig.amount, balance: r.balance };
  }
  return { action: 'ignored', reason: `Estado ${status}` };
}
