import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { columnsOf, listTables } from "../adapters/custom-schema-store.js";
import type { CustomColumn, CustomTable } from "../adapters/custom-schema-store.js";

/** GET /v1/custom-records/tables (listCustomTables, DEV-42, DEV-43): the organisation's tables with their columns. */
export async function listCustomTables(ctx: UseCaseContext, query: unknown): Promise<{ items: Array<CustomTable & { columns: CustomColumn[] }> }> {
  const session = sessionOf(ctx);
  const raw = (query ?? {}) as { kind?: unknown };
  const kind = typeof raw.kind === "string" ? raw.kind : null;
  if (kind !== null && kind !== "native_extension" && kind !== "custom") throw new ApiFailure("invalid", "kind is native_extension or custom", { fields: [{ path: "/kind", problem: "unknown kind" }] });
  const db = dbOf(ctx).pool;
  const tables = await listTables(db, session.organisationId, kind);
  return { items: await Promise.all(tables.map(async (t) => ({ ...t, columns: await columnsOf(db, session.organisationId, t.id) }))) };
}
