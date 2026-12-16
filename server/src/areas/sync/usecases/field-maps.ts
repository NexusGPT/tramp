import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { connectionIn } from "../adapters/connection-store.js";
import { newIdOf } from "../adapters/db.js";
import { foundOr404 } from "./items.js";
import { parse } from "./parse.js";

export const FieldMapBody = z
  .object({
    oldConnectionId: z.string(),
    newConnectionId: z.string(),
    pairs: z.array(z.object({ fieldId: z.string(), oldOptionId: z.string(), newOptionId: z.string() }).strict()).min(1).max(5000),
  })
  .strict();

/**
 * Map values (4.8, switching software, SYNC-18): each old software value to a new one, per field. A new value must be
 * an option of the same field → invalid otherwise. Answers how many values the entity's ready codings use that are
 * still unmapped (those codings cannot stay ready on the new software).
 */
export async function mapOldValues(ctx: UseCaseContext, rawBody: unknown): Promise<{ id: string; saved: number; unmapped: number }> {
  const session = sessionOf(ctx);
  const body = parse(FieldMapBody, rawBody);
  const db = dbOf(ctx);
  const oldConn = foundOr404(await connectionIn(db.pool, session.organisationId, session.entityIds, body.oldConnectionId));
  const newConn = foundOr404(await connectionIn(db.pool, session.organisationId, session.entityIds, body.newConnectionId));
  if (oldConn.entityId !== newConn.entityId || newConn.entityId === null) throw new ApiFailure("invalid", "both connections must belong to the same entity");
  const wrong: Array<{ path: string; problem: string }> = [];
  const fields = await db.pool.query(`SELECT id FROM accounting_field WHERE organisation_id = $1 AND id = ANY($2::text[])`, [session.organisationId, [...new Set(body.pairs.map((p) => p.fieldId))]]);
  if ((fields.rowCount ?? 0) !== new Set(body.pairs.map((p) => p.fieldId)).size) throw new ApiFailure("not_found", "no such record");
  for (const [i, p] of body.pairs.entries()) {
    const r = await db.pool.query(
      `SELECT count(*)::int AS n FROM field_option o JOIN accounting_field f ON f.id = o.field_id WHERE f.organisation_id = $1 AND f.id = $2 AND o.id = ANY($3::text[])`,
      [session.organisationId, p.fieldId, [p.oldOptionId, p.newOptionId]],
    );
    if (Number(r.rows[0]?.n) !== (p.oldOptionId === p.newOptionId ? 1 : 2)) wrong.push({ path: `pairs.${i}`, problem: "both values must be options of this field" });
  }
  if (wrong.length > 0) throw new ApiFailure("invalid", `${wrong.length} pair(s) do not fit their field`, { fields: wrong });
  await withTransaction(db, async (tx) => {
    for (const p of body.pairs) {
      const updated = await tx.query(
        `UPDATE field_map SET new_option_id = $5 WHERE old_connection_id = $1 AND new_connection_id = $2 AND field_id = $3 AND old_option_id = $4`,
        [oldConn.id, newConn.id, p.fieldId, p.oldOptionId, p.newOptionId],
      );
      if ((updated.rowCount ?? 0) > 0) continue;
      await tx.query(
        `INSERT INTO field_map (id, organisation_id, entity_id, old_connection_id, new_connection_id, field_id, old_option_id, new_option_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [newIdOf("fmap"), session.organisationId, newConn.entityId, oldConn.id, newConn.id, p.fieldId, p.oldOptionId, p.newOptionId],
      );
    }
  });
  const unmapped = await db.pool.query(
    `SELECT count(DISTINCT cv.option_id)::int AS n FROM coding c JOIN coding_value cv ON cv.coding_id = c.id
      WHERE c.entity_id = $1 AND c.state = 'ready' AND cv.option_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM field_map m WHERE m.old_connection_id = $2 AND m.new_connection_id = $3 AND m.old_option_id = cv.option_id)`,
    [newConn.entityId, oldConn.id, newConn.id],
  );
  return { id: newConn.id, saved: body.pairs.length, unmapped: Number(unmapped.rows[0]?.n ?? 0) };
}
