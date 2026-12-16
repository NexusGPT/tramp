import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { rowByKey, saveRow } from "../adapters/custom-row-store.js";
import type { CustomRow } from "../adapters/custom-row-store.js";
import { columnsOf } from "../adapters/custom-schema-store.js";
import { valuesProblems } from "../domain/custom.js";
import { nativeRecordVisible, requireTable } from "./custom-lookup.js";

export const CellsBody = z.object({ cells: z.array(z.object({ rowId: z.string().regex(/^crw_[0-9a-z]{6,40}$/), column: z.string().min(1).max(63), value: z.unknown().optional() }).strict()).min(1).max(1000) }).strict();

/**
 * POST .../rows/append and .../rows/remove (appendCustomCells, removeCustomCells, DEV-43): `append` writes each named
 * cell (typed against its column); `remove` clears it. One transaction; a row out of the table or out of scope is 404.
 */
export async function changeCustomCells(ctx: UseCaseContext, tableName: string, mode: "append" | "remove", body: z.infer<typeof CellsBody>): Promise<{ items: CustomRow[] }> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    const table = await requireTable(client, session.organisationId, tableName, true);
    const columns = await columnsOf(client, session.organisationId, table.id);
    const problems = mode === "append" ? body.cells.flatMap((c, i) => valuesProblems(columns, { [c.column]: c.value ?? null }, `/cells/${i}`)) : [];
    if (problems.length > 0) throw new ApiFailure("invalid", "the cells do not hold", { fields: problems });
    const touched = new Map<string, CustomRow>();
    for (const cell of body.cells) {
      const row = touched.get(cell.rowId) ?? (await rowByKey(client, session.organisationId, table.id, { id: cell.rowId }));
      if (row === null || (table.kind === "native_extension" && !(await nativeRecordVisible(client, session, table.nativeTable ?? "", row.nativeRecordId ?? "")))) throw new ApiFailure("not_found", "not found");
      const values = { ...row.values };
      if (mode === "append") values[cell.column] = cell.value ?? null;
      else delete values[cell.column];
      touched.set(cell.rowId, { ...row, values });
    }
    const items: CustomRow[] = [];
    for (const row of touched.values()) items.push(await saveRow(client, session.organisationId, row));
    return { items };
  });
}
