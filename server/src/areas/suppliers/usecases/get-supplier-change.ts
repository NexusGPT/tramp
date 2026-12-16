import { notFound } from "../../../core/index.js";
import { getChange } from "../adapters/change-store.js";
import type { Deps } from "./deps.js";
import { changeView } from "./views.js";

/** GET /v1/supplier-changes/{changeId} (SUP-30): one change with its old and new values. */
export async function getSupplierChange(d: Deps, changeId: string): Promise<Record<string, unknown>> {
  const c = await getChange(d.db.pool, d.session.organisationId, changeId);
  if (c === null) throw notFound();
  return { id: c.id, change: changeView(c, d.session) };
}
