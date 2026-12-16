import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { insertRow, rowByKey, saveRow } from "../adapters/custom-row-store.js";
import type { CustomRow } from "../adapters/custom-row-store.js";
import { columnsOf } from "../adapters/custom-schema-store.js";
import { newV2Id } from "../domain/basics.js";
import { valuesProblems } from "../domain/custom.js";
import { nativeRecordVisible, requireTable } from "./custom-lookup.js";

export const SetRowsBody = z
  .object({ rows: z.array(z.object({ externalKey: z.string().min(1).max(200).optional(), nativeRecordId: z.string().max(60).optional(), values: z.record(z.string(), z.unknown()) }).strict()).min(1).max(500) })
  .strict();

/**
 * PUT /v1/custom-records/tables/{tableName}/rows (setCustomRows, DEV-42, DEV-43): each row by its external key (custom
 * table) or its native record (extension), created or replaced whole. Every value is typed against its column (a number
 * column refuses "abc": `invalid`); a native record out of scope answers `not_found`. All rows or none, one transaction.
 */
export async function setCustomRows(ctx: UseCaseContext, tableName: string, body: z.infer<typeof SetRowsBody>): Promise<{ items: CustomRow[] }> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    const table = await requireTable(client, session.organisationId, tableName, true);
    const columns = await columnsOf(client, session.organisationId, table.id);
    const problems = body.rows.flatMap((r, i) => valuesProblems(columns, r.values, `/rows/${i}/values`));
    body.rows.forEach((r, i) => {
      const keyed = table.kind === "custom" ? r.externalKey !== undefined && r.nativeRecordId === undefined : r.nativeRecordId !== undefined;
      if (!keyed) problems.push({ path: `/rows/${i}`, problem: table.kind === "custom" ? "a custom table's row names its externalKey" : "an extension's row names its nativeRecordId" });
    });
    if (problems.length > 0) throw new ApiFailure("invalid", "the rows do not hold", { fields: problems });
    const items: CustomRow[] = [];
    for (const r of body.rows) {
      if (table.kind === "native_extension" && !(await nativeRecordVisible(client, session, table.nativeTable ?? "", r.nativeRecordId ?? ""))) throw new ApiFailure("not_found", "not found");
      const key = table.kind === "custom" ? { externalKey: r.externalKey as string } : { nativeRecordId: r.nativeRecordId as string };
      const existing = await rowByKey(client, session.organisationId, table.id, key);
      items.push(existing === null
        ? await insertRow(client, session.organisationId, { id: newV2Id("crw"), tableId: table.id, externalKey: r.externalKey ?? null, nativeRecordId: r.nativeRecordId ?? null, values: r.values })
        : await saveRow(client, session.organisationId, { ...existing, values: r.values }));
    }
    return { items };
  });
}
