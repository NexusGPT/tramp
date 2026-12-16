import type { DuplicatesApi } from "@tramp/contracts";
import { z } from "zod";
import { hasColumn } from "../areas/entities/columns.js";
import { dbOf, newId, notFound, sessionOf, withTransaction } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { loadDuplicateViews } from "./list-duplicates.js";

/**
 * A verdict is recorded ONCE: the update only touches an undecided duplicate of the session's entities, in one
 * statement, so two people deciding at the same moment get one verdict and one `conflict` (never two writes).
 * A duplicate across two entities (second_entity_id) is decided only by a person holding BOTH (multi-entity.md 6);
 * with one of the two it is not found, like a missing one.
 * The refund flag is set exactly on `double_payment` (the table's CHECK refuses it otherwise).
 */
/** `second` is the column, or NULL on a database before 0004 (version 1's tests): one entity's duplicate, as in version 1. */
const decideSql = (second: string): string => `
UPDATE duplicate SET verdict = $1, refund_to_ask = $2, decided_by = $3, decided_at = $4
WHERE id = $5 AND entity_id = ANY($6::text[]) AND (${second} IS NULL OR ${second} = ANY($6::text[])) AND verdict IS NULL
RETURNING coalesce(${second}, entity_id) AS entity_id, second_movement_id`;
const existsSql = (second: string): string =>
  `SELECT verdict FROM duplicate WHERE id = $1 AND entity_id = ANY($2::text[]) AND (${second} IS NULL OR ${second} = ANY($2::text[]))`;
/**
 * Two purchases: the second payment is a purchase of its own
 * and needs its own document, so it gets a normal "document missing" item that To do chases like any other, in the
 * second payment's own entity.
 * A movement already holding an open item (one per movement) keeps it.
 */
const OPEN_ITEM_SQL = `
INSERT INTO open_item (id, entity_id, movement_id, state, opened_on) VALUES ($1, $2, $3, 'waiting', $4)
ON CONFLICT (movement_id) DO NOTHING`;
const DecidedRow = z.object({ entity_id: z.string(), second_movement_id: z.string() });

/** POST /v1/duplicates/{duplicateId}/decision: Double payment (ask a refund) or two purchases. */
export async function decideDuplicate(ctx: UseCaseContext, input: RouteInput<z.infer<typeof DuplicatesApi.DuplicateParams>, undefined, z.infer<typeof DuplicatesApi.DecideDuplicateBody>>): Promise<z.infer<typeof DuplicatesApi.DuplicateView>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const { duplicateId } = input.params;
  const { verdict } = input.body;
  const values = [verdict, verdict === "double_payment", session.personId, ctx.ports.clock.now(), duplicateId, session.entityIds];
  const second = (await hasColumn(db.pool, "duplicate", "second_entity_id")) ? "second_entity_id" : "NULL::text";
  const decided = await withTransaction(db, async (client) => {
    const updated = await client.query(decideSql(second), values);
    if (updated.rowCount !== 1) return false;
    if (verdict === "two_purchases") {
      const row = DecidedRow.parse(updated.rows[0]);
      await client.query(OPEN_ITEM_SQL, [newId("open_item"), row.entity_id, row.second_movement_id, ctx.ports.clock.today()]);
    }
    return true;
  });
  if (!decided) {
    const existing = await db.pool.query(existsSql(second), [duplicateId, session.entityIds]);
    if (existing.rowCount === 0) throw notFound();
    throw new ApiFailure("conflict", "this pair already has a verdict");
  }
  const [view] = await loadDuplicateViews(db, session, { ids: [duplicateId] });
  if (view === undefined) throw new ApiFailure("internal", `duplicate ${duplicateId} was decided but could not be read back`);
  return view;
}
