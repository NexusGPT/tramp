import { newId } from "../../../core/ids.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { scanBillRow } from "../intake/scan.js";
import { inTransaction, newV2Id } from "../store.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * POST /v1/bills/{billId}/copy (copyBill): a new draft at `to_check` with the source's supplier, amounts, account,
 * reference, description and lines; no invoice number (a copy is a new bill), origin `copy`, the same file.
 */
export async function copyBill(ctx: UseCaseContext, billId: string) {
  const { session, pool } = partsOf(ctx);
  return inTransaction(pool, async (sql) => {
    const source = await billInScope(sql, session, billId);
    const id = newId("bill");
    await sql(
      `INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, vat_cents, vat_currency, issued_on, due_on, iban, reference, file_key, source, stage, created_by, created_at, origin, description)
       SELECT $2, entity_id, supplier_id, NULL, total_cents, total_currency, vat_cents, vat_currency, NULL, NULL, iban, reference, file_key, 'upload', 'to_check', $3, $4::timestamptz, 'copy', description
         FROM bill WHERE id = $1`,
      [source.id, id, session.personId, ctx.ports.clock.now()],
    );
    const lines = await sql<{ id: string }>(`SELECT id FROM bill_line WHERE bill_id = $1 ORDER BY position`, [source.id]);
    for (const l of lines) {
      await sql(
        `INSERT INTO bill_line (id, organisation_id, bill_id, position, kind, description, amount_cents, amount_currency, vat_amount_cents, vat_amount_currency, item_name, quantity_milli, unit_price_cents, unit_price_currency)
         SELECT $2, organisation_id, $3, position, kind, description, amount_cents, amount_currency, vat_amount_cents, vat_amount_currency, item_name, quantity_milli, unit_price_cents, unit_price_currency FROM bill_line WHERE id = $1`,
        [l.id, newV2Id("bln"), id],
      );
    }
    await scanBillRow(sql, session.organisationId, id);
    return { id, copiedFrom: source.id, stage: "to_check", lines: lines.length };
  });
}
