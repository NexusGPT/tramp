import type { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { insertTable, tableByName } from "../adapters/custom-schema-store.js";
import type { CustomTable } from "../adapters/custom-schema-store.js";
import { newV2Id } from "../domain/basics.js";
import type { CreateTableBody } from "../domain/custom.js";

/** POST /v1/custom-records/tables (createCustomTable, DEV-42, DEV-43): a name taken in the organisation answers `conflict`. */
export async function createCustomTable(ctx: UseCaseContext, body: z.infer<typeof CreateTableBody>): Promise<CustomTable> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`custom_table:${session.organisationId}`]);
    if ((await tableByName(client, session.organisationId, body.apiName)) !== null) throw new ApiFailure("conflict", `the name ${body.apiName} is taken`);
    return insertTable(client, { id: newV2Id("ctb"), organisationId: session.organisationId, kind: body.kind, apiName: body.apiName, label: body.label, nativeTable: body.nativeTable ?? null });
  });
}
