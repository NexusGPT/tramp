import type { JobContext, RunTime } from "../../../jobs/context.js";
import { messageOf } from "../../../jobs/context.js";
import { accountsOf, insertAccount, markKnown } from "../adapters/account-store.js";
import { newV2Id } from "../domain/basics.js";
import { formatIban, sameIban } from "../domain/iban.js";
import { inTransaction, logEvent } from "../usecases/deps.js";

interface Seen {
  organisation_id: string;
  supplier_id: string;
  iban: string;
  movement_id: string;
  paid_on: string;
}

/**
 * Rule L1 (vendors.md section 7, SUP-05): a bank account becomes `known` when a payment to it is SEEN on the bank:
 * the movement of a bill's payment order is paired with the bill (version 1's mark-bill-paid sets the order
 * `seen_on_bank` with its movement), and the movement's counterparty IBAN equals the bill's IBAN. The account row
 * (made `known` with its first paid date and movement, or written `known` from `bank_seen`) and `known_ibans` change
 * in one transaction, with one event. Approval alone never does this (HR-SUP-01). Answers how many it learned.
 */
export async function learnSeenAccounts(job: JobContext, time: RunTime): Promise<number> {
  const seen = await job.db.pool.query<Seen>(
    `SELECT s.organisation_id, s.id AS supplier_id, b.iban, m.id AS movement_id, to_char(m.date, 'YYYY-MM-DD') AS paid_on
       FROM payment_order po
       JOIN bill b ON b.id = po.bill_id AND b.entity_id = po.entity_id
       JOIN supplier s ON s.id = b.supplier_id
       JOIN movement m ON m.id = po.movement_id AND m.entity_id = po.entity_id
      WHERE po.state = 'seen_on_bank' AND m.direction = 'out'
        AND upper(replace(COALESCE(m.counterparty_iban, ''), ' ', '')) = upper(replace(b.iban, ' ', ''))
        AND NOT EXISTS (SELECT 1 FROM unnest(s.known_ibans) k WHERE upper(replace(k, ' ', '')) = upper(replace(b.iban, ' ', '')))
      ORDER BY m.date, m.id`,
  );
  let learned = 0;
  for (const row of seen.rows) {
    try {
      await inTransaction(job.db.pool, async (tx) => {
        const live = (await accountsOf(tx, row.organisation_id, row.supplier_id)).find((a) => a.state !== "archived" && sameIban(a.iban, row.iban));
        const id = live?.id ?? newV2Id("sba");
        if (!live) {
          await insertAccount(tx, { id, organisationId: row.organisation_id, supplierId: row.supplier_id, iban: formatIban(row.iban), holderName: null, bic: null, state: "known", source: "bank_seen" });
        }
        await markKnown(tx, { organisationId: row.organisation_id, supplierId: row.supplier_id, id, iban: formatIban(row.iban), paidOn: row.paid_on, movementId: row.movement_id });
      });
      await logEvent(job.db, { organisationId: row.organisation_id, personId: null, action: "suppliers.account_known", recordId: row.supplier_id, at: time.now, detail: { movementId: row.movement_id } });
      learned += 1;
    } catch (error) {
      job.log("error", "suppliers.learn_seen_account_failed", { supplierId: row.supplier_id, movementId: row.movement_id, error: messageOf(error) });
    }
  }
  return learned;
}
