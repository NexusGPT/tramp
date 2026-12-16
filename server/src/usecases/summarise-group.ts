import { isGroupShown, shareOfTotal, sumMoney } from "@tramp/contracts";
import type { EntitiesApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, sessionOf } from "../core/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { entitySummaries } from "./summarise-entity.js";

type GroupResponse = z.infer<typeof EntitiesApi.GroupResponse>;

/**
 * GET /v1/group: Every entity in scope at once; 'not shown' with one entity (docs/CONTRACT.md "## Organisation model").
 * - shown = isGroupShown(the WHOLE organisation's entity count), the same count as Me's groupShown (delta 16):
 *   a member of one centre of a three-centre group still has Group, with her own centre as its only row.
 * - rows = the entities in the caller's scope (session.entityIds), each the entity summary, most waiting money first
 *   ("which centre needs attention"; the phone can re-sort), ties by name.
 * - the top waiting is the sum of the rows, never computed a second way; each share = percentHalfUp(row, group).
 */
export async function getGroup(ctx: UseCaseContext, input: RouteInput<undefined, z.infer<typeof EntitiesApi.MonthQuery>, undefined>): Promise<GroupResponse> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const counted = await db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM entity WHERE organisation_id = $1`, [session.organisationId]);
  if (!isGroupShown(Number(counted.rows[0]?.n ?? 0))) return { shown: false, reason: "single_entity" };

  const today = ctx.ports.clock.today();
  const month = input.query.month ?? today.slice(0, 7);
  const rows = (await entitySummaries(db, session, session.entityIds, month, today)).sort(
    (a, b) => b.waiting.total.cents - a.waiting.total.cents || a.entity.name.localeCompare(b.entity.name, "fr-BE") || a.entity.id.localeCompare(b.entity.id),
  );
  // The group's waiting from the rows themselves: one row per entity, so every waiting item is summed once.
  const oldest = rows.flatMap((r) => (r.waiting.oldestPaidOn === null ? [] : [r.waiting.oldestPaidOn])).sort()[0] ?? null;
  const waiting = {
    count: rows.reduce((s, r) => s + r.waiting.count, 0),
    total: sumMoney(rows.map((r) => r.waiting.total)),
    lateCount: rows.reduce((s, r) => s + r.waiting.lateCount, 0),
    oldestPaidOn: oldest,
  };
  return { shown: true, month, waiting, entities: rows.map((r) => ({ ...r, shareOfWaitingPercent: shareOfTotal(r.waiting.total, waiting.total) })) };
}
