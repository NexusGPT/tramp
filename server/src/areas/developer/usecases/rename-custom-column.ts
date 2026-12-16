import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { renameValueKey } from "../adapters/custom-row-store.js";
import { columnsOf, renameColumn } from "../adapters/custom-schema-store.js";
import type { CustomColumn } from "../adapters/custom-schema-store.js";
import { requireTable } from "./custom-lookup.js";

/**
 * PATCH /v1/custom-records/tables/{tableName}/columns/{columnName} (renameCustomColumn): a new api name; a name taken
 * answers `conflict`. The rows' values move to the new name in the same transaction.
 */
export async function renameCustomColumn(ctx: UseCaseContext, tableName: string, columnName: string, apiName: string): Promise<CustomColumn> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    const table = await requireTable(client, session.organisationId, tableName, true);
    const columns = await columnsOf(client, session.organisationId, table.id);
    const column = columns.find((c) => c.apiName === columnName);
    if (column === undefined) throw new ApiFailure("not_found", "not found");
    if (apiName !== columnName && columns.some((c) => c.apiName === apiName)) throw new ApiFailure("conflict", `the column ${apiName} exists`);
    await renameValueKey(client, session.organisationId, table.id, columnName, apiName);
    return renameColumn(client, session.organisationId, column.id, apiName);
  });
}
