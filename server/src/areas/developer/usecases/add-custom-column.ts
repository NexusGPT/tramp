import type { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { columnsOf, insertColumn } from "../adapters/custom-schema-store.js";
import type { CustomColumn } from "../adapters/custom-schema-store.js";
import { newV2Id } from "../domain/basics.js";
import type { AddColumnBody } from "../domain/custom.js";
import { requireTable } from "./custom-lookup.js";

/** POST /v1/custom-records/tables/{tableName}/columns (addCustomColumn, DEV-42): a typed column; a name taken answers `invalid`. */
export async function addCustomColumn(ctx: UseCaseContext, tableName: string, body: z.infer<typeof AddColumnBody>): Promise<CustomColumn> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    const table = await requireTable(client, session.organisationId, tableName, true);
    if ((await columnsOf(client, session.organisationId, table.id)).some((c) => c.apiName === body.apiName)) {
      throw new ApiFailure("invalid", `the column ${body.apiName} exists`, { fields: [{ path: "/apiName", problem: "taken in this table" }] });
    }
    return insertColumn(client, session.organisationId, {
      id: newV2Id("ccl"), tableId: table.id, apiName: body.apiName, label: body.label, type: body.type, linkTable: body.linkTable ?? null, options: body.options ?? null,
    });
  });
}
