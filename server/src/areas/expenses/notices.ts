import { recordId } from "./ids.js";
import { areaPort } from "../../ports/v2/index.js";
import type { AreaPorts } from "../../ports/v2/index.js";
import { NOTICE_LINK_DAYS } from "./constants.js";
import type { Db } from "./db.js";

/** One notice of this area to one person (EXP-04 missing items, reminders, a receipt that reached its payment). */
export interface ExpenseNotice {
  organisationId: string;
  entityId: string;
  recipientPersonId: string;
  kind: "expense_missing" | "expense_reminder" | "expense_receipt_received" | "expense_changes_requested" | "expense_repayment_requested" | "expense_not_recognised";
  expenseId: string;
  movementId: string;
  facts: Record<string, unknown>;
  dedupeKey: string;
}

/** The notices port of svc-notices, or null while it is not registered. */
function noticesPort(): AreaPorts["notices"] | null {
  try {
    return areaPort("notices");
  } catch {
    return null;
  }
}

/**
 * Sends one notice through the notices port (notifications.md: delivery follows each person's preferences). While
 * that port is not registered, the ONE notice record is written here instead, so the person's list still holds it:
 * a STAND-IN named in docs/lanes/svc-expenses.md "Core seams" (subject type `expense`). Same dedupe key, same answer:
 * a second call, even a simultaneous one, writes nothing (UNIQUE (organisation_id, dedupe_key)).
 * `now` is the instant of the call or of the scheduled run that sends it.
 */
export async function sendNotice(db: Db, now: string, n: ExpenseNotice): Promise<boolean> {
  const linkPath = `/expenses/${n.expenseId}`;
  const facts = { ...n.facts, expenseId: n.expenseId, linkPath };
  const port = noticesPort();
  if (port !== null) {
    const sent = await port.send({ organisationId: n.organisationId, entityId: n.entityId, recipientPersonId: n.recipientPersonId, kind: n.kind, subjectType: "expense", subjectId: n.expenseId, facts, dedupeKey: n.dedupeKey });
    return sent.created;
  }
  const expires = new Date(Date.parse(now) + NOTICE_LINK_DAYS * 86_400_000).toISOString();
  const r = await db.query(
    `INSERT INTO notice (id, organisation_id, entity_id, recipient_kind, recipient_person_id, kind, "group", subject_type, subject_id, facts,
       link_path, link_kind, link_expires_at, mandatory, dedupe_key, sent_by_area, created_at)
     VALUES ($1, $2, $3, 'person', $4, $5, 'personal', 'expense', $6, $7::jsonb, $8, 'screen', $9, false, $10, 'expenses', $11)
     ON CONFLICT (organisation_id, dedupe_key) DO NOTHING`,
    [recordId("notice"), n.organisationId, n.entityId, n.recipientPersonId, n.kind, n.expenseId, JSON.stringify(facts), linkPath, expires, n.dedupeKey, now],
  );
  return (r.rowCount ?? 0) > 0;
}

/** The words a notice lists for the missing kinds: "receipt, memo" (EXP-04). */
export function missingWords(kinds: readonly string[]): string {
  return kinds.map((k) => k.replace("_", " ")).join(", ");
}
