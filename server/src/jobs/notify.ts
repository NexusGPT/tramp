import { formatEuro } from "@tramp/contracts";
import type { IsoDate, Money } from "@tramp/contracts";
import { checkedNotice, displayDate, documentMissingNotice } from "../adapters/push/index.js";
import type { PushNotice } from "../ports/index.js";
import type { JobContext } from "./context.js";
import { messageOf } from "./context.js";

/**
 * Who a scheduled run notifies, and with what. Reminders and new items go to the people who work on the entity:
 * its active members (whole organisation or linked to it); with none, the organisation's active finance leads. A
 * hand-over goes to the active finance leads. The accountant never receives one. Notices go to phones only: a
 * scheduled run never emails anyone (supplier mail leaves only after a person's tap).
 */
export async function entityPeopleTokens(job: JobContext, organisationId: string, entityId: string): Promise<string[]> {
  const r = await job.db.pool.query<{ push_token: string }>(
    `WITH members AS (
       SELECT p.id FROM person p
        WHERE p.organisation_id = $1 AND p.status = 'active' AND p.role = 'member'
          AND (p.whole_organisation OR EXISTS (SELECT 1 FROM person_entity pe WHERE pe.person_id = p.id AND pe.entity_id = $2 AND pe.organisation_id = $1))),
     leads AS (
       SELECT p.id FROM person p WHERE p.organisation_id = $1 AND p.status = 'active' AND p.role = 'finance_lead' AND NOT EXISTS (SELECT 1 FROM members))
     SELECT d.push_token FROM device_registration d
      WHERE d.person_id IN (SELECT id FROM members UNION SELECT id FROM leads) ORDER BY d.push_token`,
    [organisationId, entityId],
  );
  return r.rows.map((x) => x.push_token);
}

export async function financeLeadTokens(job: JobContext, organisationId: string): Promise<string[]> {
  const r = await job.db.pool.query<{ push_token: string }>(
    `SELECT d.push_token FROM device_registration d JOIN person p ON p.id = d.person_id
      WHERE p.organisation_id = $1 AND p.status = 'active' AND p.role = 'finance_lead' ORDER BY d.push_token`,
    [organisationId],
  );
  return r.rows.map((x) => x.push_token);
}

export interface PaymentFacts {
  movementId: string;
  counterparty: string;
  amount: Money;
  paidOn: IsoDate;
}

/** "Garage Nordique · €1,731.40 · paid 17 Oct 2026 · document missing" (adapter-push's own wording). */
export const missingNotice = (tokens: string[], p: PaymentFacts): PushNotice =>
  documentMissingNotice({ deviceTokens: tokens, supplier: p.counterparty, amount: p.amount, paidOn: p.paidOn, movementId: p.movementId });

/** The hand-over to the finance lead (domain-chase: "pass to parent finance"). */
export function handOverNotice(tokens: string[], p: PaymentFacts, days: number): PushNotice {
  const supplier = p.counterparty.trim().replace(/\s+/g, " ").slice(0, 80);
  return checkedNotice({
    deviceTokens: tokens,
    title: "Passed to you",
    body: `${supplier} · ${formatEuro(p.amount)} · paid ${displayDate(p.paidOn)} · no document after ${days} days`,
    target: { kind: "movement", movementId: p.movementId },
  });
}

/**
 * Sends one notice AFTER its record is saved (the port's rule: notify is not idempotent, so the record comes first
 * and a retry never notifies twice). No phone registered = nothing to send. A failure is logged with Apple's real
 * reason and does not stop the run: the record already says what happened.
 */
export async function sendNotice(job: JobContext, notice: PushNotice, about: Record<string, string>): Promise<number> {
  if (notice.deviceTokens.length === 0) {
    job.log("info", "job.push.no_phone", about);
    return 0;
  }
  try {
    const { delivered } = await job.ports.push.notify(notice);
    return delivered;
  } catch (error) {
    job.log("error", "job.push.failed", { ...about, error: messageOf(error) });
    return 0;
  }
}
