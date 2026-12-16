import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { renameTable, tableByName } from "../adapters/custom-schema-store.js";
import type { CustomTable } from "../adapters/custom-schema-store.js";
import { requireTable } from "./custom-lookup.js";

/** PATCH /v1/custom-records/tables/{tableName} (renameCustomTable): a new api name; a name taken answers `conflict`. */
export async function renameCustomTable(ctx: UseCaseContext, tableName: string, apiName: string): Promise<CustomTable> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`custom_table:${session.organisationId}`]);
    const table = await requireTable(client, session.organisationId, tableName, true);
    if (apiName !== table.apiName && (await tableByName(client, session.organisationId, apiName)) !== null) throw new ApiFailure("conflict", `the name ${apiName} is taken`);
    return renameTable(client, session.organisationId, table.id, apiName);
  });
}
