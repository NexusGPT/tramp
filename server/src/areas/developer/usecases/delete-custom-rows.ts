import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { deleteRows } from "../adapters/custom-row-store.js";
import { requireTable } from "./custom-lookup.js";

export const DeleteRowsBody = z.object({ rowIds: z.array(z.string().regex(/^crw_[0-9a-z]{6,40}$/)).min(1).max(1000) }).strict();

/**
 * DELETE /v1/custom-records/tables/{tableName}/rows (deleteCustomRows): answers how many rows went. The `conflict` of
 * a table an approval policy uses waits for approvals.md's policy conditions on custom columns (not built yet).
 */
export async function deleteCustomRows(ctx: UseCaseContext, tableName: string, rowIds: string[]): Promise<{ count: number }> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    const table = await requireTable(client, session.organisationId, tableName, true);
    return { count: await deleteRows(client, session.organisationId, table.id, rowIds) };
  });
}
