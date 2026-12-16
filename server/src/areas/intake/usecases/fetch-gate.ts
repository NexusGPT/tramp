import type { Session } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { FETCH_MERCHANTS } from "../constants.js";
import { organisationSetting } from "../store.js";
import type { Sql } from "../store.js";

/**
 * Receipt fetching runs only for a person who switched it on, in an organisation that allows it (extension.md section
 * 7; Q2: off for the organisation until the admin allows it, then off per person until they switch it on).
 * Answers the person's extension install that has it on.
 */
export async function requireFetchOn(sql: Sql, session: Session): Promise<{ installId: string }> {
  if ((await organisationSetting(sql, session.organisationId, "extension_fetch_receipts")) !== true) {
    throw new ApiFailure("not_allowed", "the organisation has not switched receipt fetching on");
  }
  const on = await sql<{ id: string }>(
    `SELECT id FROM client_install WHERE organisation_id = $1 AND person_id = $2 AND kind = 'extension' AND fetch_receipts ORDER BY last_seen_at DESC, id LIMIT 1`,
    [session.organisationId, session.personId],
  );
  if (on[0] === undefined) throw new ApiFailure("not_allowed", "receipt fetching is switched off in this person's extension");
  return { installId: on[0].id };
}

/** The merchant of a payment, by the name its bank line gives (`Bol.com`, `AMAZON EU SARL`): the first FETCH_MERCHANTS key whose name is in it. */
export function merchantOf(counterparty: string): string | null {
  const text = counterparty.toLowerCase();
  return FETCH_MERCHANTS.find((m) => text.includes(m) || text.includes(m.split(".")[0] ?? m)) ?? null;
}

/** This person's own card payments still without a pair: the expenses area's `expense` rows whose spender is the person. */
export const OWN_OPEN_PAYMENTS = `SELECT m.id AS movement_id, m.entity_id, to_char(m.date, 'YYYY-MM-DD') AS date, m.amount_cents::text AS cents, m.counterparty
  FROM expense e JOIN movement m ON m.id = e.movement_id AND m.entity_id = e.entity_id
 WHERE e.organisation_id = $1 AND e.spender_person_id = $2 AND e.entity_id = ANY($3::text[]) AND m.direction = 'out'
   AND NOT EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.entity_id = m.entity_id AND p.state IN ('sure', 'confirmed'))`;
