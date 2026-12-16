import { MATCHING_RUN_DAYS } from "@tramp/contracts";
import { addDays } from "../domain/chase/index.js";
import { newId } from "../core/index.js";
import type { JobContext, RunTime } from "./context.js";
import { jobEvent, messageOf } from "./context.js";
import { newMovementRow } from "./movement-parts.js";

export interface NewMovement {
  id: string;
  entityId: string;
  date: string;
}

const compact = (s: string): string => s.replace(/\s+/g, "").toUpperCase();

/**
 * job.bankRead (C25: once per day): every bank link that is connected (or ends soon) and names its account is read
 * back C47 days. A movement the copy already holds (same account, same bank id) is not added again, so a rerun adds
 * nothing; one dated after today is left for the day it is booked. One event row per link read, also when the bank
 * failed (its real message in the row and the log), so the copy can say when each account was last read.
 * Returns the movements added, oldest first.
 */
export async function bankRead(job: JobContext, time: RunTime): Promise<NewMovement[]> {
  const links = await job.db.pool.query<{ id: string; entity_id: string; organisation_id: string; iban: string }>(
    `SELECT c.id, c.entity_id, e.organisation_id, c.bank_account_iban AS iban
       FROM connection c JOIN entity e ON e.id = c.entity_id
      WHERE c.kind = 'bank' AND c.state IN ('connected', 'ends_soon') AND c.bank_account_iban IS NOT NULL ORDER BY c.id`,
  );
  const added: NewMovement[] = [];
  for (const link of links.rows) {
    const event = { organisationId: link.organisation_id, action: "job.bankRead", recordId: link.id, at: time.now };
    try {
      const since = addDays(time.today, -MATCHING_RUN_DAYS);
      const listed = await job.ports.bank.listMovements({ iban: link.iban, since });
      let skipped = 0;
      let inserted = 0;
      for (const m of listed) {
        const row = newMovementRow(m, time.today);
        if ("skip" in row || compact(m.bankAccountIban) !== compact(link.iban)) {
          skipped += 1;
          if ("skip" in row) job.log("info", "job.bankRead.left_out", { connectionId: link.id, bankId: m.bankId, why: row.skip });
          continue;
        }
        const ins = await job.db.pool.query<{ id: string; date: string }>(
          `INSERT INTO movement (id, entity_id, bank_account_iban, date, time, direction, amount_cents, amount_currency, counterparty, counterparty_iban,
                                 reference, bank_id, structured_reference, free_text, bank_transaction_code, execution_date)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'EUR', $8, $9, $10, $11, $12, $13, $14, $15)
           ON CONFLICT (bank_account_iban, bank_id) DO NOTHING RETURNING id, to_char(date, 'YYYY-MM-DD') AS date`,
          [newId("movement"), link.entity_id, link.iban, row.date, row.time, row.direction, row.cents, row.counterparty, row.counterpartyIban,
            row.reference, row.bankId, row.structuredReference, row.freeText, row.bankTransactionCode, row.executionDate],
        );
        for (const r of ins.rows) added.push({ id: r.id, entityId: link.entity_id, date: r.date });
        inserted += ins.rowCount ?? 0;
      }
      await job.db.pool.query(`UPDATE connection SET last_read_at = $3 WHERE id = $1 AND entity_id = $2`, [link.id, link.entity_id, time.now]);
      await jobEvent(job, { ...event, detail: { read: listed.length, added: inserted, leftOut: skipped, since } });
    } catch (error) {
      job.log("error", "job.bankRead.failed", { connectionId: link.id, error: messageOf(error) });
      await jobEvent(job, { ...event, detail: { failed: messageOf(error) } });
    }
  }
  // stable sort: within one day, the bank's own order (the adapter lists oldest first)
  return added.sort((a, b) => a.date.localeCompare(b.date));
}
