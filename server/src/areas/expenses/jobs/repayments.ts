import type { JobContext, RunTime } from "../../../jobs/context.js";
import { jobEvent } from "../../../jobs/context.js";
import { withTransaction } from "../../../core/index.js";
import { referenceDigits } from "../structured-reference.js";

interface Open { id: string; organisationId: string; entityId: string; originId: string; amountCents: number; currency: string; reference: string; linked: number }

/**
 * EXP-37: an incoming movement that carries a repayment's structured reference, on the entity's account, closes it:
 * `repaid` once the linked movements reach the amount, `partly_paid` before (EXP_REPAYMENT_PARTIAL). The same amount
 * with another reference is never taken (EXP-H5). A movement is linked to one repayment at most. When the repayment is
 * repaid, its expense is closed. Only repayments of a card payment (origin `movement`); pay-backs' are theirs. An
 * incoming amount counts only in the repayment's own currency: two currencies are never added.
 * svc-pay-backs owns repayments (the lead's ruling, 16 Dec): once its payBacks port merges with a repayment request and
 * its matcher, this part asks through that port and this run retires (docs/lanes/svc-expenses.md).
 */
export async function matchRepayments(job: JobContext, time: RunTime): Promise<{ linked: number }> {
  const open = await job.db.pool.query<Open>(
    `SELECT r.id, r.organisation_id AS "organisationId", r.entity_id AS "entityId", r.origin_id AS "originId", r.amount_cents::int AS "amountCents", r.amount_currency AS currency,
       r.structured_reference AS reference,
       coalesce((SELECT sum(m.amount_cents) FROM movement m WHERE m.id = ANY(r.movement_ids) AND m.amount_currency = r.amount_currency), 0)::int AS linked
     FROM repayment r WHERE r.origin_type = 'movement' AND r.state IN ('awaiting_payment', 'partly_paid')
       AND EXISTS (SELECT 1 FROM expense e WHERE e.movement_id = r.origin_id AND e.organisation_id = r.organisation_id) ORDER BY r.id`,
  );
  let linked = 0;
  for (const r of open.rows) {
    const incoming = await job.db.pool.query<{ id: string; reference: string | null; amountCents: number }>(
      `SELECT m.id, m.reference, m.amount_cents::int AS "amountCents" FROM movement m
       WHERE m.entity_id = $1 AND m.direction = 'in' AND m.reference IS NOT NULL AND m.amount_currency = $2
         AND NOT EXISTS (SELECT 1 FROM repayment x WHERE m.id = ANY(x.movement_ids)) ORDER BY m.date, m.id`,
      [r.entityId, r.currency],
    );
    for (const m of incoming.rows.filter((mv) => referenceDigits(mv.reference) === r.reference)) {
      const done = await withTransaction(job.db, async (c) => {
        const row = (await c.query<{ state: string; ids: string[] }>(`SELECT state, movement_ids AS ids FROM repayment WHERE id = $1 FOR UPDATE`, [r.id])).rows[0];
        const taken = await c.query(`SELECT 1 FROM repayment WHERE $1 = ANY(movement_ids)`, [m.id]);
        if (row === undefined || taken.rows.length > 0 || (row.state !== "awaiting_payment" && row.state !== "partly_paid")) return false;
        const total = r.linked + m.amountCents;
        const state = total >= r.amountCents ? "repaid" : "partly_paid";
        await c.query(`UPDATE repayment SET movement_ids = array_append(movement_ids, $2), state = $3 WHERE id = $1`, [r.id, m.id, state]);
        if (state === "repaid") await c.query(`UPDATE expense SET state = 'closed' WHERE movement_id = $1 AND organisation_id = $2 AND state = 'repayment_requested'`, [r.originId, r.organisationId]);
        r.linked = total;
        return true;
      });
      if (!done) continue;
      linked++;
      await jobEvent(job, { organisationId: r.organisationId, action: "job.expenses.repayments", recordId: r.id, at: time.now, detail: { movementId: m.id } });
    }
  }
  return { linked };
}
