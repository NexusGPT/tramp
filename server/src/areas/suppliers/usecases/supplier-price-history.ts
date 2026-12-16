import { notFound } from "../../../core/index.js";
import { priceHistory } from "../adapters/contract-use-store.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { parseOr400 } from "../domain/basics.js";
import { PriceHistoryQuery } from "../domain/contract-schemas.js";
import type { Deps } from "./deps.js";

/** GET /v1/suppliers/{supplierId}/price-history (SUP-44): unit prices of the supplier's contract lines over time, per entity in scope. */
export async function supplierPriceHistory(d: Deps, supplierId: string, query: unknown): Promise<Record<string, unknown>> {
  const q = parseOr400(PriceHistoryQuery, query);
  const { pool } = d.db;
  if ((await getSupplierRow(pool, d.session.organisationId, supplierId)) === null) throw notFound();
  const rows = await priceHistory(pool, d.session.organisationId, supplierId, d.session.entityIds, q.product ? `%${q.product}%` : null);
  return {
    supplierId,
    prices: rows.map((r) => ({ contractId: r.contractId, entityId: r.entityId, startOn: r.startOn, product: r.product, unitPrice: { cents: r.unitPriceCents, currency: r.currency }, unit: r.unit })),
  };
}
