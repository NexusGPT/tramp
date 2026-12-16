import { areaPort } from "../../ports/v2/index.js";
import type { AreaPorts } from "../../ports/v2/index.js";
import type { Db } from "./db.js";

/**
 * The AI port of svc-ai-helpers when it may be called for this organisation: the port is registered AND the
 * organisation holds an AI key that tramp has not locked. Otherwise null, and NOTHING is sent (EXP-H4, EXP-H8): the
 * check runs before any prompt is built.
 */
export async function aiFor(db: Db, organisationId: string): Promise<AreaPorts["ai"] | null> {
  let port: AreaPorts["ai"];
  try {
    port = areaPort("ai");
  } catch {
    return null;
  }
  const key = await db.query(`SELECT 1 FROM ai_key WHERE organisation_id = $1 AND locked_by_tramp_at IS NULL LIMIT 1`, [organisationId]);
  return key.rows.length > 0 ? port : null;
}

/** The facts of a payment an AI prompt may hold: amount, supplier, date, card digits. Never an attendee or a person. */
export function paymentPrompt(x: { amountCents: number; amountCurrency: string; counterparty: string; date: string; memo: string | null }): Record<string, unknown> {
  return { amount: { cents: x.amountCents, currency: x.amountCurrency }, supplier: x.counterparty, date: x.date, memo: x.memo };
}
