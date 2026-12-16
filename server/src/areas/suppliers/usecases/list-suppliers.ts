import { spendOf } from "../adapters/spend-store.js";
import { listSupplierRows } from "../adapters/supplier-store.js";
import { eur, parseOr400 } from "../domain/basics.js";
import { SUP_PAGE_SIZE, SUP_SPEND_DAYS } from "../domain/constants.js";
import { addDays } from "../domain/dates.js";
import { ListSuppliersQuery } from "../domain/schemas.js";
import type { Deps } from "./deps.js";
import { supplierView } from "./views.js";

/**
 * GET /v1/suppliers (SUP-01): the organisation's suppliers by name, each with its spend in the last SUP_SPEND_DAYS
 * counted ONLY over the reader's entities (a Lumen member sees Delvaux at €0.00). `search` matches the name, the
 * email, or the VAT number once the supplier extension exists. Keyset paging by `after` (the last id of a page).
 */
export async function listSuppliers(d: Deps, query: unknown): Promise<Record<string, unknown>> {
  const q = parseOr400(ListSuppliersQuery, query);
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  const rows = await listSupplierRows(pool, organisationId, {
    search: q.search ?? null,
    after: q.after ?? null,
    limit: SUP_PAGE_SIZE + 1,
    hasVat: true,
  });
  const page = rows.slice(0, SUP_PAGE_SIZE);
  const since = addDays(d.ports.clock.today(), -SUP_SPEND_DAYS);
  const spend = await spendOf(pool, organisationId, page.map((r) => r.id), entityIds, since);
  const shown = page
    .map((r): Record<string, unknown> => ({ ...supplierView(r, d.session), spend: eur(spend.get(r.id) ?? 0) }))
    .filter((r) => q.status === undefined || r["status"] === q.status);
  return { suppliers: shown, spendSince: since, next: rows.length > SUP_PAGE_SIZE ? (page[page.length - 1]?.id ?? null) : null };
}
