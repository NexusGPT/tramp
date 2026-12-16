import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { insertOutsidePayment, suppliersByKey } from "../adapters/postgres.js";
import { OUTSIDE_PAYMENTS_MAX_LINES } from "../constants.js";
import { parseOutsidePayments } from "../domain.js";

/**
 * POST /v1/fee-forms/{entityId}/{year}/outside-payments (BILL-80): the year's payments made outside tramp to fee
 * beneficiaries, from a CSV, so the 281.50 form counts them. All lines or none: an unknown supplier, a date outside
 * the year or a bad amount refuses the file, naming each line. The entity is checked by the core (entityId in scope).
 */
export async function importOutsidePayments(ctx: UseCaseContext, entityId: string, year: number, body: { csv: string; fileName?: string }): Promise<Record<string, unknown>> {
  const session = sessionOf(ctx);
  const lines = parseOutsidePayments(body.csv, year, OUTSIDE_PAYMENTS_MAX_LINES);
  const importedFrom = body.fileName ?? `outside-payments-${year}.csv`;
  return withTransaction(dbOf(ctx), async (c) => {
    const suppliers = await suppliersByKey(c, session.organisationId, [...new Set(lines.map((l) => l.supplier))]);
    const unknown = lines.filter((l) => !suppliers.has(l.supplier) && !suppliers.has(l.supplier.toLowerCase()));
    if (unknown.length > 0) {
      throw new ApiFailure("invalid", `${unknown.length} line(s) name a supplier tramp does not know; nothing was written`, {
        fields: unknown.map((l) => ({ path: `body/csv/${l.line}`, problem: `unknown supplier ${l.supplier.slice(0, 80)}` })),
      });
    }
    const ids: string[] = [];
    for (const l of lines) {
      const supplierId = suppliers.get(l.supplier) ?? suppliers.get(l.supplier.toLowerCase())!;
      ids.push(await insertOutsidePayment(c, { organisationId: session.organisationId, supplierId, paidOn: l.paidOn, cents: l.cents, currency: l.currency, kind: l.kind, importedFrom }));
    }
    return { id: entityId, entityId, year, imported: ids.length, outsidePaymentIds: ids };
  });
}
