import type { JobContext, RunTime } from "../../../jobs/context.js";
import { jobEvent } from "../../../jobs/context.js";
import { withTransaction } from "../../../core/index.js";
import { CARD_LOOKBACK_DAYS, CARD_WORDS } from "../constants.js";
import { addDays } from "../db.js";
import { recordId } from "../ids.js";
import { factsByIds } from "../load.js";
import { recurringMemo } from "../memo-rules.js";
import { missingWords, sendNotice } from "../notices.js";
import type { ExpenseNotice } from "../notices.js";
import { missingOf, requirementsOf, saveRequirements } from "../requirements.js";

interface CardMovement { id: string; entityId: string; organisationId: string; iban: string; date: string; counterparty: string; text: string }

/** The last four digits a bank writes after a card word ("card 4421", "CARTE 4421", "**** 4421"). */
export function last4Of(text: string): string | null {
  const m = CARD_WORDS.exec(text);
  return m?.[1] ?? m?.[2] ?? null;
}

/**
 * EXP-01: each outgoing card movement becomes an expense of the card's holder, with its requirements, a recurring
 * memo when one fits (EXP-16), and one notice of what is missing (EXP-04). A card seen for the first time is
 * recorded without a holder (the admin links it once); its movements wait until it has one. One expense per
 * movement, even when two runs overlap (a lock on the movement, and a NOT EXISTS on the insert).
 */
export async function cardExpenses(job: JobContext, time: RunTime): Promise<{ created: number; cardsSeen: number }> {
  const r = await job.db.pool.query<CardMovement>(
    `SELECT m.id, m.entity_id AS "entityId", ent.organisation_id AS "organisationId", m.bank_account_iban AS iban, to_char(m.date, 'YYYY-MM-DD') AS date,
       m.counterparty, coalesce(m.reference, '') || ' ' || m.counterparty AS text
     FROM movement m JOIN entity ent ON ent.id = m.entity_id
     WHERE m.direction = 'out' AND m.date >= $1::date AND NOT EXISTS (SELECT 1 FROM expense e WHERE e.movement_id = m.id)
       AND (coalesce(m.reference, '') || ' ' || m.counterparty) ~* '(card|carte|kaart|karte|cb|visa|mastercard|maestro|\\*\\*)'
     ORDER BY m.date, m.id`,
    [addDays(time.today, -CARD_LOOKBACK_DAYS)],
  );
  let created = 0;
  let cardsSeen = 0;
  for (const mv of r.rows) {
    const last4 = last4Of(mv.text);
    if (last4 === null) continue;
    // the notice is sent after the commit: the notices part reads the expense on its own connection
    const made = await withTransaction(job.db, async (c): Promise<{ id: string; notice: ExpenseNotice | null } | null> => {
      await c.query(`SELECT pg_advisory_xact_lock(hashtext('card-expense:' || $1))`, [mv.id]);
      const card = await c.query<{ id: string; holder: string | null }>(
        `SELECT id, holder_person_id AS holder FROM bank_card WHERE organisation_id = $1 AND entity_id = $2 AND bank_account_iban = $3 AND last4 = $4 ORDER BY id LIMIT 1`,
        [mv.organisationId, mv.entityId, mv.iban, last4],
      );
      let row = card.rows[0];
      if (row === undefined) {
        row = { id: recordId("bank_card"), holder: null };
        await c.query(`INSERT INTO bank_card (id, organisation_id, entity_id, bank_account_iban, last4, first_seen_on, last_seen_on) VALUES ($1, $2, $3, $4, $5, $6, $6)`, [row.id, mv.organisationId, mv.entityId, mv.iban, last4, mv.date]);
        cardsSeen++;
      } else await c.query(`UPDATE bank_card SET last_seen_on = greatest(coalesce(last_seen_on, $2::date), $2::date) WHERE id = $1`, [row.id, mv.date]);
      if (row.holder === null) return null;
      const memo = await recurringMemo(c, { organisationId: mv.organisationId, personId: row.holder, counterparty: mv.counterparty, bankCardId: row.id });
      const id = recordId("expense");
      const ins = await c.query(
        `INSERT INTO expense (id, organisation_id, entity_id, movement_id, spender_person_id, bank_card_id, memo, memo_source, state, cleared_by_ai, changed_after_sync)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8, 'to_complete', false, false WHERE NOT EXISTS (SELECT 1 FROM expense WHERE movement_id = $4)`,
        [id, mv.organisationId, mv.entityId, mv.id, row.holder, row.id, memo, memo === null ? null : "recurring"],
      );
      if ((ins.rowCount ?? 0) === 0) return null;
      const [x] = await factsByIds(c, mv.organisationId, [id]);
      if (x === undefined) return null;
      const reqs = await requirementsOf(c, x);
      await saveRequirements(c, x, reqs);
      const missing = missingOf(reqs);
      const notice: ExpenseNotice | null = missing.length === 0 ? null : {
        organisationId: x.organisationId, entityId: x.entityId, recipientPersonId: x.spenderPersonId, kind: "expense_missing",
        expenseId: x.id, movementId: x.movementId, facts: { missing: missingWords(missing), missingKinds: missing }, dedupeKey: `expense:${x.id}:${time.today}`,
      };
      return { id, notice };
    });
    if (made === null) continue;
    const expenseId = made.id;
    if (made.notice !== null) await sendNotice(job.db.pool, time.now, made.notice);
    created++;
    await jobEvent(job, { organisationId: mv.organisationId, action: "job.expenses.cards", recordId: expenseId, at: time.now, detail: { movementId: mv.id } });
  }
  return { created, cardsSeen };
}
