import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { priceBillRows } from "../fx/price-bills.js";
import type { PriceableRow } from "../fx/price-bills.js";
import { euros, partsOf, storeAndLink, toCsv } from "./kit.js";

/**
 * POST /v1/tables/{tableKey}/export (exportTable, the bill-pay keys of dashboards.md): `bills`, `payment_orders` and
 * `paid_bills` as CSV of the rows in the person's scope, answered as a signed link. Other table keys belong to other
 * parts' tables and are refused here (`invalid`).
 */
export const ExportTableBody = z.object({ entityId: z.string().optional() }).strict();
const KEYS = ["bills", "payment_orders", "paid_bills"] as const;

export async function exportTable(ctx: UseCaseContext, tableKey: string, body: z.infer<typeof ExportTableBody>) {
  if (!(KEYS as readonly string[]).includes(tableKey)) throw new ApiFailure("invalid", `this export takes the tables ${KEYS.join(", ")}`, { fields: [{ path: "/params/tableKey", problem: "unknown table" }] });
  const { session, sql } = partsOf(ctx);
  const entities = body.entityId === undefined ? session.entityIds : session.entityIds.filter((e) => e === body.entityId);
  let rows: Array<Array<string | number | null>>;
  if (tableKey === "payment_orders") {
    const r = await sql<Record<string, string | null>>(`SELECT id, entity_id, bill_id, to_iban, reference, amount_cents::text AS cents, state, created_at::text AS created_at FROM payment_order WHERE entity_id = ANY($1::text[]) ORDER BY created_at, id`, [entities]);
    rows = [["id", "entity", "bill", "to_iban", "reference", "amount", "state", "created_at"], ...r.map((x) => [x.id ?? null, x.entity_id ?? null, x.bill_id ?? null, x.to_iban ?? null, x.reference ?? null, euros(x.cents ?? null), x.state ?? null, x.created_at ?? null])];
  } else {
    const stages = tableKey === "paid_bills" ? ["paid"] : ["to_check", "to_approve", "to_pay", "paid", "rejected"];
    const raw = await sql<PriceableRow & { entity_id: string; supplier: string | null; number: string | null; due_on: string | null; stage: string }>(
      `SELECT b.id, b.entity_id, s.name AS supplier, b.number, b.total_cents::text AS total_cents, b.total_currency, b.vat_cents::text AS vat_cents, b.vat_currency,
              to_char(b.issued_on, 'YYYY-MM-DD') AS issued_on, b.created_at, b.due_on::text AS due_on, b.stage
         FROM bill b LEFT JOIN supplier s ON s.id = b.supplier_id WHERE b.entity_id = ANY($1::text[]) AND b.stage = ANY($2::text[]) ORDER BY b.created_at, b.id`,
      [entities, stages],
    );
    // Each bill's euro value (blank with no ECB rate) beside its own amount and currency (docs/CORE-SEAMS-V2.md).
    const { rows: priced, originals } = await priceBillRows(raw);
    rows = [["id", "entity", "supplier", "number", "total_eur", "own_amount", "own_currency", "rate_date", "issued_on", "due_on", "stage"], ...priced.map((x) => {
      const o = originals.get(x.id);
      return [x.id, x.entity_id, x.supplier, x.number, euros(x.total_cents), o ? euros(o.amount.cents) : euros(x.total_cents), o?.amount.currency ?? "EUR", o?.rateDate ?? null, x.issued_on, x.due_on, x.stage];
    })];
  }
  const now = ctx.ports.clock.now();
  const download = await storeAndLink(ctx, `exports/${session.organisationId}/${tableKey}-${now.replace(/[^0-9]/g, "").slice(0, 14)}.csv`, `${tableKey}.csv`, "text/csv", new Uint8Array(Buffer.from(toCsv(rows))));
  return { id: session.organisationId, tableKey, rows: rows.length - 1, download };
}
