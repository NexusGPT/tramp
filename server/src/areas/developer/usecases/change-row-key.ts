import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { rowByKey, saveRow } from "../adapters/custom-row-store.js";
import type { CustomRow } from "../adapters/custom-row-store.js";
import { requireTable } from "./custom-lookup.js";

export const ChangeKeyBody = z.object({ externalKey: z.string().min(1).max(200) }).strict();

/** PATCH .../rows/{rowId} (changeRowKey, DEV-43): a new external key; two rows with one key answer `conflict`. */
export async function changeRowKey(ctx: UseCaseContext, tableName: string, rowId: string, externalKey: string): Promise<CustomRow> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    const table = await requireTable(client, session.organisationId, tableName, true);
    if (table.kind !== "custom") throw new ApiFailure("invalid", "an extension's row is keyed by its native record");
    const row = await rowByKey(client, session.organisationId, table.id, { id: rowId });
    if (row === null) throw new ApiFailure("not_found", "not found");
    const other = await rowByKey(client, session.organisationId, table.id, { externalKey });
    if (other !== null && other.id !== row.id) throw new ApiFailure("conflict", `another row holds the key ${externalKey}`);
    return saveRow(client, session.organisationId, { ...row, externalKey });
  });
}
