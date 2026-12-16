import { newId } from "../../../core/ids.js";
import type { Sql } from "../store.js";

/**
 * Auto-submit (bill-pay.md BILL-35 for mail drafts, BILL-10 for imported ones): a complete draft goes to approval on
 * its own when the organisation turned it on and every check passes. A mail draft: `intake_setting.auto_submit`
 * (`immediately`, `after_1`, `after_2`): nothing left to check, no open red alert, and the supplier's last N bills
 * needed no edit (no correctBill in their activity). An import: `auto_submit_imports`. The submission rules are the
 * spine 8 rule set, which has no evaluator yet: while an organisation has any, nothing is submitted alone.
 */
const AFTER = { immediately: 0, after_1: 1, after_2: 2 } as const;

export async function autoSubmit(sql: Sql, d: { organisationId: string; billId: string; supplierId: string; now: string }, kind: "mail" | "import", toCheck: readonly string[]): Promise<boolean> {
  const s = (await sql<{ auto_submit: string; auto_submit_imports: boolean }>(`SELECT auto_submit, auto_submit_imports FROM intake_setting WHERE organisation_id = $1`, [d.organisationId]))[0];
  if (s === undefined || (kind === "mail" ? s.auto_submit === "off" : !s.auto_submit_imports) || toCheck.length > 0) return false;
  const rules = (await sql<{ r: unknown[] }>(`SELECT submission_rules AS r FROM bill_setting WHERE organisation_id = $1`, [d.organisationId]))[0]?.r ?? [];
  if (rules.length > 0) return false;
  const bill = (await sql<{ ok: boolean; red: boolean }>(
    `SELECT (number IS NOT NULL AND total_cents IS NOT NULL AND due_on IS NOT NULL AND iban IS NOT NULL AND stage = 'to_check') AS ok,
            EXISTS (SELECT 1 FROM bill_alert a WHERE a.bill_id = bill.id AND a.severity = 'red' AND a.dismissed_at IS NULL) AS red FROM bill WHERE id = $1`,
    [d.billId],
  ))[0];
  if (bill === undefined || !bill.ok || bill.red) return false;
  if (kind === "mail") {
    const n = AFTER[s.auto_submit as keyof typeof AFTER] ?? null;
    if (n === null) return false;
    const last = await sql<{ edited: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM event_log l WHERE l.record_id = b.id AND l.action = 'correctBill') AS edited FROM bill b JOIN entity e ON e.id = b.entity_id
        WHERE e.organisation_id = $1 AND b.supplier_id = $2 AND b.id <> $3 ORDER BY b.created_at DESC LIMIT $4`,
      [d.organisationId, d.supplierId, d.billId, n],
    );
    if (last.length < n || last.some((b) => b.edited)) return false;
  }
  await sql(`UPDATE bill SET stage = 'to_approve', auto_submitted = true WHERE id = $1 AND stage = 'to_check'`, [d.billId]);
  await sql(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, NULL, 'autoSubmitBill', $3, $4::timestamptz, $5::jsonb)`, [
    newId("event_log"), d.organisationId, d.billId, d.now, JSON.stringify({ kind, setting: kind === "mail" ? s.auto_submit : "auto_submit_imports" }),
  ]);
  return true;
}
