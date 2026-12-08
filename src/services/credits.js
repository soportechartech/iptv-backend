import { HttpError } from '../errors.js';

/**
 * Único punto que mueve saldo. Bloquea la fila del revendedor (FOR UPDATE) y escribe el ledger
 * en la misma transacción. external_ref garantiza idempotencia (pagos repetidos no acreditan dos veces).
 */
export async function adjustCredits(c, { resellerId, amount, source, note = null, externalRef = null, customerId = null, subscriptionId = null, actorId = null, allowNegative = false }) {
  if (!Number.isInteger(amount) || amount === 0) throw new HttpError(400, 'invalid_amount', 'La cantidad de créditos debe ser un entero distinto de 0');
  const u = await c.query('select id, role, credit_balance from users where id=$1 for update', [resellerId]);
  const reseller = u.rows[0];
  if (!reseller || reseller.role !== 'reseller') throw new HttpError(404, 'reseller_not_found', 'Revendedor no encontrado');
  if (externalRef) {
    const dup = await c.query('select id from credit_ledger where external_ref=$1', [externalRef]);
    if (dup.rowCount) return { duplicate: true, balance: reseller.credit_balance, entryId: dup.rows[0].id };
  }
  const balance = reseller.credit_balance + amount;
  if (balance < 0 && !allowNegative) {
    throw new HttpError(409, 'insufficient_credits', `Saldo insuficiente: tenés ${reseller.credit_balance} crédito(s) y se necesitan ${-amount}`);
  }
  await c.query('update users set credit_balance=$1, updated_at=now() where id=$2', [balance, resellerId]);
  const e = await c.query(
    `insert into credit_ledger (reseller_id, amount, balance_after, source, reference_note, external_ref, customer_id, subscription_id, actor_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
    [resellerId, amount, balance, source, note, externalRef, customerId, subscriptionId, actorId]);
  return { duplicate: false, balance, entry: e.rows[0] };
}
