import type { MatchingOutcome } from "../usecases/run-matching.js";
import type { JobContext } from "./context.js";
import { entityPeopleTokens, missingNotice, sendNotice } from "./notify.js";

/**
 * One notice per open item a matching run created for a payment with no document at all (PRD loop 1, step 5:
 * "supplier, amount, date, document missing"). The open item is already saved, so a rerun never notifies twice.
 * Returns how many notices went out.
 */
export async function notifyOpened(job: JobContext, outcome: MatchingOutcome): Promise<number> {
  const pending = outcome.opened.filter((o) => o.kind === "pending").map((o) => o.movementId);
  if (pending.length === 0) return 0;
  const rows = await job.db.pool.query<{ id: string; counterparty: string; cents: string; paid_on: string }>(
    `SELECT id, counterparty, amount_cents::text AS cents, to_char(date, 'YYYY-MM-DD') AS paid_on
       FROM movement WHERE entity_id = $1 AND id = ANY($2::text[]) ORDER BY date, id`,
    [outcome.entityId, pending],
  );
  const tokens = await entityPeopleTokens(job, outcome.organisationId, outcome.entityId);
  let sent = 0;
  for (const m of rows.rows) {
    const facts = { movementId: m.id, counterparty: m.counterparty, amount: { cents: Number(m.cents), currency: "EUR" as const }, paidOn: m.paid_on };
    await sendNotice(job, missingNotice(tokens, facts), { movementId: m.id, why: "new item" });
    if (tokens.length > 0) sent += 1;
  }
  return sent;
}
