import { listChanges } from "../adapters/change-store.js";
import { parseOr400 } from "../domain/basics.js";
import { ChangesQuery } from "../domain/schemas.js";
import type { Deps } from "./deps.js";
import { changeView } from "./views.js";

/** GET /v1/supplier-changes (SUP-30): the organisation's supplier changes, by state and supplier. */
export async function listSupplierChanges(d: Deps, query: unknown): Promise<Record<string, unknown>> {
  const q = parseOr400(ChangesQuery, query);
  const rows = await listChanges(d.db.pool, d.session.organisationId, { state: q.state ?? null, supplierId: q.supplierId ?? null });
  return { changes: rows.map((c) => changeView(c, d.session)) };
}
