import { q } from '../db.js';
import { redis } from '../redis.js';
import { getSettings } from './settings.js';
import { todayAR } from '../util.js';

// Resumen del negocio: lo usan el resumen diario de Sim y el inicio del panel del Owner
export async function buildSummary() {
  const s = await getSettings();
  const [expiring, reports, lowBal, stats, resellers] = await Promise.all([
    q(`select coalesce(r.username,'(directos)') as reseller, c.username, c.display_name, c.phone, s.expires_at, s.max_screens
         from users c join subscriptions s on s.customer_id=c.id left join users r on r.id=c.parent_id and r.role='reseller'
        where c.role='customer' and c.status='active' and s.status='active' and not s.is_demo
          and s.expires_at > now() and s.expires_at <= now() + interval '72 hours' order by s.expires_at`),
    q(`select t.id, u.username as reseller, t.method, t.amount_ars, t.credits_requested, t.reference, t.created_at
         from transfer_reports t join users u on u.id=t.reseller_id where t.status='pending' order by t.created_at`),
    q(`select username, credit_balance from users where role='reseller' and status='active' and credit_balance <= $1 order by credit_balance`, [s.low_balance_threshold ?? 2]),
    q(`select
         count(*) filter (where c.role='customer' and s.expires_at > now() and not s.is_demo and s.status='active' and c.status='active') as active_monthly,
         count(*) filter (where c.role='customer' and s.expires_at > now() and s.is_demo and s.status='active') as active_demos,
         count(*) filter (where c.role='customer' and s.expires_at between now() - interval '24 hours' and now() and not s.is_demo) as expired_last_24h
       from users c left join subscriptions s on s.customer_id=c.id`),
    q(`select id, username from users where role='reseller' and status='active'`),
  ]);
  const ledger24 = (await q(`select source, sum(amount) as credits, count(*) as moves from credit_ledger where created_at > now() - interval '24 hours' group by source`)).rows;
  const day = todayAR();
  const demosToday = [];
  for (const r of resellers.rows) {
    const n = Number((await redis.get(`demos:${r.id}:${day}`)) ?? 0);
    if (n) demosToday.push({ reseller: r.username, demos: n });
  }
  return {
    generatedAt: new Date().toISOString(), brand: s.brand_name,
    expiring72h: expiring.rows, pendingTransferReports: reports.rows, lowBalanceResellers: lowBal.rows,
    stats: stats.rows[0], ledgerLast24h: ledger24, demosToday,
  };
}
