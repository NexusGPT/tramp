import type { ReadValues } from "@tramp/contracts";
import type { Session } from "../../ports/index.js";
import { RECEIPT_DAYS_AFTER, RECEIPT_DAYS_BEFORE, RECEIPT_MATCH_OTHERS } from "./constants.js";
import type { Db } from "./db.js";
import { addDays, fold } from "./db.js";
import { FACTS_SELECT } from "./load.js";
import type { ExpenseFacts } from "./load.js";

/**
 * EXP-02: the open expense a receipt belongs to. Same amount, the bank's date inside the receipt's window (the
 * receipt dated up to 5 days before the bank's date and 1 day after), and no receipt yet. The sender's own expenses
 * first, then (EXP_RECEIPT_MATCH_OTHERS) those of the other people in the sender's entities. Among several, the
 * closest date wins, then the supplier's name; two equally good ones are no match (the person attaches it by hand).
 */
export async function matchReceipt(db: Db, session: Session, read: ReadValues, opts: { ownOnly?: boolean } = {}): Promise<{ expense: ExpenseFacts; own: boolean } | null> {
  if (read.total === null || read.date === null) return null;
  const from = addDays(read.date, -RECEIPT_DAYS_AFTER);
  const to = addDays(read.date, RECEIPT_DAYS_BEFORE);
  const r = await db.query<ExpenseFacts>(
    `${FACTS_SELECT}
     WHERE e.organisation_id = $1 AND m.entity_id = ANY($2::text[]) AND e.state IN ('to_complete', 'submitted', 'changes_requested')
       AND ((m.amount_currency = $6::text AND m.amount_cents = $3)
            OR (m.original_amount_currency = $6::text AND m.original_amount_cents = $3))
       AND m.date BETWEEN $4::date AND $5::date
       AND NOT EXISTS (SELECT 1 FROM pair p JOIN document d ON d.id = p.document_id
                       WHERE p.movement_id = e.movement_id AND p.state <> 'rejected' AND d.source <> 'structured_file')
     ORDER BY e.id`,
    [session.organisationId, session.entityIds, read.total.cents, from, to, read.total.currency],
  );
  const own = r.rows.filter((x) => x.spenderPersonId === session.personId);
  const best = pick(own, read) ?? (RECEIPT_MATCH_OTHERS && !opts.ownOnly && own.length === 0 ? pick(r.rows, read) : null);
  return best === null ? null : { expense: best, own: best.spenderPersonId === session.personId };
}

function score(x: ExpenseFacts, read: ReadValues): [number, number] {
  const days = Math.abs(Date.parse(`${x.date}T00:00:00Z`) - Date.parse(`${read.date ?? x.date}T00:00:00Z`)) / 86_400_000;
  const s = read.supplier === null ? "" : fold(read.supplier);
  const name = s.length > 0 && (fold(x.counterparty).includes(s) || s.includes(fold(x.counterparty))) ? 0 : 1;
  return [days, name];
}

function pick(rows: readonly ExpenseFacts[], read: ReadValues): ExpenseFacts | null {
  const ranked = rows.map((x) => ({ x, s: score(x, read) })).sort((a, b) => a.s[0] - b.s[0] || a.s[1] - b.s[1]);
  const [first, second] = ranked;
  if (first === undefined) return null;
  if (second !== undefined && second.s[0] === first.s[0] && second.s[1] === first.s[1]) return null;
  return first.x;
}
