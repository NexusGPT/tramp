import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { listRows } from "../adapters/custom-row-store.js";
import type { CustomRow } from "../adapters/custom-row-store.js";
import { pageOf } from "../domain/basics.js";
import { requireTable } from "./custom-lookup.js";

/**
 * GET /v1/custom-records/tables/{tableName}/rows (listCustomRows, DEV-42, DEV-43): one page by id. A native extension
 * lists only rows whose record is in the reader's scope (section 9: an Aurore member sees no person scoped to Cobalt only).
 */
export async function listCustomRows(ctx: UseCaseContext, tableName: string, query: unknown): Promise<{ items: CustomRow[]; next: string | null }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const table = await requireTable(db, session.organisationId, tableName);
  const page = pageOf(query);
  const items = await listRows(db, session.organisationId, table, { entityIds: session.entityIds, after: page.after, pageSize: page.pageSize });
  return { items, next: items.length === page.pageSize ? (items[items.length - 1]?.id ?? null) : null };
}
