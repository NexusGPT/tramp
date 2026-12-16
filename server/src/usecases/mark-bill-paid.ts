import { ReadValues } from "@tramp/contracts";
import { newId, withTransaction } from "../core/index.js";
import { billDocument, paysBill } from "../jobs/bill-match.js";
import type { PayableBill, PayingMovement } from "../jobs/bill-match.js";
import { jobEvent } from "../jobs/context.js";
import type { JobContext, RunTime } from "../jobs/context.js";

/**
 * R-015: a new bank movement marks its bill paid (job.markBillPaid; run by server/src/jobs/, no route). In ONE
 * transaction, with the entity's bills to pay locked: the ONE bill of the movement's entity in stage `to_pay` that
 * the movement pays (bill-match.ts) moves to `paid`; its payment order, if handed to the bank app, is `seen_on_bank`
 * with the movement; the bill becomes a document (unless one of that number and total exists), so the matching run
 * pairs this movement with it and sends a second payment of the same bill to "paid twice".
 * Two bills the movement could pay: none is marked (a person decides), and the log says so.
 * Money (docs/CORE-SEAMS-V2.md "A read amount keeps its currency"; owner svc-bills-pay since dd5d566d): a bill is paid
 * by a movement only in the bill's OWN currency, to the cent: a euro bill by the movement's amount (its account's euros),
 * a foreign bill only by the movement's original bank amount in that same currency. The same number of euro cents never
 * pays a foreign bill. A foreign bill is marked paid without its document while version 1's ReadValues (the document's
 * read total) takes euros only: no euro value is ever written in its place.
 */
export async function markBillPaid(job: JobContext, input: { entityId: string; movementId: string; time: RunTime }): Promise<{ billId: string } | null> {
  const { entityId, movementId, time } = input;
  const paid = await withTransaction(job.db, async (client) => {
    // to_jsonb(m) reads the 0004 columns when present (original amount) and null on a 0001+0002 database
    const mv = await client.query<Omit<PayingMovement, "cents"> & { cents: string; currency: string; original_cents: string | null; original_currency: string | null; organisation_id: string }>(
      `SELECT to_char(coalesce(m.execution_date, m.date), 'YYYY-MM-DD') AS day, m.direction, m.amount_cents::text AS cents, m.amount_currency AS currency,
              to_jsonb(m) ->> 'original_amount_cents' AS original_cents, to_jsonb(m) ->> 'original_amount_currency' AS original_currency,
              m.counterparty_iban AS "counterpartyIban", m.reference, m.structured_reference AS "structuredReference", m.free_text AS "freeText",
              e.organisation_id
         FROM movement m JOIN entity e ON e.id = m.entity_id WHERE m.id = $1 AND m.entity_id = $2`,
      [movementId, entityId],
    );
    const row = mv.rows[0];
    if (row === undefined) throw new Error(`mark-bill-paid: no movement ${movementId} in entity ${entityId}`);
    const { currency: movementCurrency, original_cents: originalCents, original_currency: originalCurrency, ...paying } = row;
    const movement: PayingMovement = { ...paying, cents: Number(row.cents) };
    if (movement.direction !== "out") return null;
    // what the movement paid in each currency it shows: its account's amount, and the original bank amount when foreign
    const paidIn = new Map<string, number>([[movementCurrency, movement.cents]]);
    if (originalCents !== null && originalCurrency !== null) paidIn.set(originalCurrency, Number(originalCents));

    const bills = await client.query<Omit<PayableBill, "cents" | "vatCents"> & { cents: string; vatCents: string | null; currency: string }>(
      `SELECT b.id, s.name AS supplier, b.number, b.total_cents::text AS cents, b.total_currency AS currency, b.vat_cents::text AS "vatCents",
              to_char(b.issued_on, 'YYYY-MM-DD') AS "issuedOn", to_char(b.due_on, 'YYYY-MM-DD') AS "dueOn",
              to_char(b.created_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS "createdOn", b.iban, b.reference, b.file_key AS "fileKey", b.source
         FROM bill b JOIN supplier s ON s.id = b.supplier_id
        WHERE b.entity_id = $1 AND b.stage = 'to_pay' AND b.total_cents = ANY($2::bigint[]) FOR UPDATE OF b`,
      [entityId, [...paidIn.values()]],
    );
    const payable = bills.rows.map((b) => ({ ...b, cents: Number(b.cents), vatCents: b.vatCents === null ? null : Number(b.vatCents) }));
    // a bill is paid in its own currency only: the movement's amount in that currency, to the cent
    const matches = payable.filter((b) => paidIn.get(b.currency) === b.cents && paysBill({ ...movement, cents: b.cents }, b));
    if (matches.length !== 1 || matches[0] === undefined) {
      if (matches.length > 1) job.log("warn", "job.markBillPaid.ambiguous", { entityId, movementId, billIds: matches.map((b) => b.id) });
      return null;
    }
    const bill = matches[0];
    await client.query(`UPDATE bill SET stage = 'paid' WHERE id = $1 AND entity_id = $2 AND stage = 'to_pay'`, [bill.id, entityId]);
    const order = await client.query(
      `UPDATE payment_order SET state = 'seen_on_bank', movement_id = $3 WHERE bill_id = $1 AND entity_id = $2 AND state = 'handed_to_bank_app'`,
      [bill.id, entityId, movementId],
    );
    if (bill.currency !== "EUR") {
      // version 1's ReadValues takes euros only: the document of a foreign bill waits rather than carry a euro value
      job.log("warn", "job.markBillPaid.foreignDocumentWaits", { entityId, movementId, billId: bill.id, currency: bill.currency });
      return { billId: bill.id, organisationId: row.organisation_id, paymentOrder: (order.rowCount ?? 0) > 0, documentAdded: false };
    }
    const doc = billDocument(bill);
    const read = ReadValues.parse(doc.read);
    const docAdded = await client.query(
      `INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_by, created_at)
       SELECT $1, $2, $3, $4, $5, $6, $7::jsonb, NULL, $8
        WHERE NOT EXISTS (SELECT 1 FROM document WHERE entity_id = $2
                           AND (file_key = $3 OR (read->>'invoiceNumber' = $9 AND read->'total'->>'cents' = $10)))`,
      [newId("document"), entityId, bill.fileKey, doc.fileName, doc.contentType, bill.source, JSON.stringify(read), time.now, bill.number, String(bill.cents)],
    );
    return { billId: bill.id, organisationId: row.organisation_id, paymentOrder: (order.rowCount ?? 0) > 0, documentAdded: (docAdded.rowCount ?? 0) > 0 };
  });
  if (paid === null) return null;
  await jobEvent(job, {
    organisationId: paid.organisationId,
    action: "job.markBillPaid",
    recordId: paid.billId,
    at: time.now,
    detail: { movementId, paymentOrderSeen: paid.paymentOrder, documentAdded: paid.documentAdded },
  });
  return { billId: paid.billId };
}
