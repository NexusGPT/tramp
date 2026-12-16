import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { invalidField, parseInput } from "../input.js";
import { ENT_IMPORT_MAX_ROWS } from "./import-rows.js";
import { readImport, recheck } from "./import-store.js";
import type { ImportView } from "./import-store.js";

const Edit = z.object({ index: z.number().int().min(1), drop: z.literal(true).optional() }).catchall(z.unknown());
const Body = z.object({ rows: z.array(Edit).min(1).max(ENT_IMPORT_MAX_ROWS) }).strict();

/**
 * PATCH /v1/entity-imports/{importId} (updateEntityImport): edits (the given fields replace the row's) and drops
 * (`drop: true`); a new index adds a typed row. Every row is checked again. A confirmed import answers 409.
 */
export async function updateEntityImport(ctx: UseCaseContext, importId: string, body: unknown): Promise<ImportView> {
  const b = parseInput(Body, body);
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  return withTransaction(db, async (client) => {
    const current = await readImport(client, session, importId, true);
    if (current.state === "confirmed") throw new ApiFailure("conflict", "this import is confirmed: it cannot change");
    const byIndex = new Map(current.rows.map((r) => [r.index, { index: r.index, fields: { ...r.fields }, readFrom: r.readFrom }]));
    for (const edit of b.rows) {
      const { index, drop, ...fields } = edit;
      if (drop === true) {
        if (!byIndex.delete(index)) throw invalidField(`rows.${index}`, "no such row");
        continue;
      }
      const row = byIndex.get(index) ?? { index, fields: {}, readFrom: "typed" };
      for (const [k, v] of Object.entries(fields)) {
        if (v === null || v === "") delete row.fields[k];
        else row.fields[k] = v;
      }
      byIndex.set(index, { ...row, readFrom: row.readFrom.endsWith("(edited)") ? row.readFrom : `${row.readFrom} (edited)` });
    }
    const rows = await recheck(client, session.organisationId, [...byIndex.values()].sort((a, c) => a.index - c.index));
    await client.query(`UPDATE entity_import SET rows = $3::jsonb, state = 'to_review' WHERE id = $1 AND organisation_id = $2`, [importId, session.organisationId, JSON.stringify(rows)]);
    return readImport(client, session, importId);
  });
}
