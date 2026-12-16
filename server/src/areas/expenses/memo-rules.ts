import { recordId } from "./ids.js";
import type { Db } from "./db.js";
import { fold } from "./db.js";
import type { ExpenseFacts } from "./load.js";

export type MemoScope = "supplier" | "card" | "supplier_and_card";

/** The key a recurring memo keeps for a supplier: the movement's counterparty without case or accents. */
export const counterpartyKey = (counterparty: string): string => fold(counterparty).replace(/\s+/g, " ");

/** Saves the spender's recurring memo (EXP-16): one rule per person, scope and key; a new text replaces the old. */
export async function saveMemoRule(db: Db, x: ExpenseFacts, text: string, scope: MemoScope): Promise<{ id: string }> {
  const key = scope === "card" ? null : counterpartyKey(x.counterparty);
  const card = scope === "supplier" ? null : x.bankCardId;
  const found = await db.query<{ id: string }>(
    `SELECT id FROM memo_rule WHERE organisation_id = $1 AND person_id = $2 AND scope = $3 AND counterparty_key IS NOT DISTINCT FROM $4 AND bank_card_id IS NOT DISTINCT FROM $5`,
    [x.organisationId, x.spenderPersonId, scope, key, card],
  );
  const id = found.rows[0]?.id;
  if (id !== undefined) {
    await db.query(`UPDATE memo_rule SET text = $2 WHERE id = $1`, [id, text]);
    return { id };
  }
  const fresh = recordId("memo_rule");
  await db.query(
    `INSERT INTO memo_rule (id, organisation_id, entity_id, person_id, scope, counterparty_key, bank_card_id, text) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [fresh, x.organisationId, x.entityId, x.spenderPersonId, scope, key, card, text],
  );
  return { id: fresh };
}

/** The recurring memo a new payment of this person takes, if one of their rules fits it (card and supplier first). */
export async function recurringMemo(db: Db, p: { organisationId: string; personId: string; counterparty: string; bankCardId: string | null }): Promise<string | null> {
  const r = await db.query<{ text: string }>(
    `SELECT text FROM memo_rule WHERE organisation_id = $1 AND person_id = $2 AND (
       (scope = 'supplier' AND counterparty_key = $3) OR (scope = 'card' AND bank_card_id = $4) OR (scope = 'supplier_and_card' AND counterparty_key = $3 AND bank_card_id = $4))
     ORDER BY CASE scope WHEN 'supplier_and_card' THEN 0 WHEN 'card' THEN 1 ELSE 2 END, id LIMIT 1`,
    [p.organisationId, p.personId, counterpartyKey(p.counterparty), p.bankCardId],
  );
  return r.rows[0]?.text ?? null;
}
