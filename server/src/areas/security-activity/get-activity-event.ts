import { dbOf, notFound, sessionOf } from "../../core/index.js";
import type { UseCaseContext } from "../../ports/index.js";
import { readEvent } from "./events.js";
import { visibleTo } from "./list-activity.js";
import { factsOf, namesOf } from "./records.js";
import type { RecordFacts } from "./records.js";
import { idsToName, masked, viewOf } from "./view.js";
import type { EventView } from "./view.js";

/**
 * GET /v1/activity/{eventId}: one event with its before and after values (security-roles.md W6), secrets masked
 * (R16, R17). Version 1's rows keep no before and after: they answer null until the writer stores them (Core seams).
 * Another organisation's event, or one outside the caller's scope, answers the not_found of a missing one.
 */
export async function getActivityEvent(
  ctx: UseCaseContext,
  eventId: string,
): Promise<EventView & { before: unknown; after: unknown; detail: unknown }> {
  const session = sessionOf(ctx);
  const pool = dbOf(ctx).pool;
  const row = await readEvent(pool, session.organisationId, eventId);
  if (row === null) throw notFound();
  const facts = (await factsOf(pool, session.organisationId, [row.record_id])).get(row.record_id);
  if (!visibleTo(session, facts)) throw notFound();
  const factMap = new Map<string, RecordFacts>(facts === undefined ? [] : [[row.record_id, facts]]);
  const names = await namesOf(pool, session.organisationId, idsToName([row], factMap));
  return {
    ...viewOf(row, facts, names),
    before: masked(row.detail.before ?? null, "before"),
    after: masked(row.detail.after ?? null, "after"),
    detail: masked(row.detail),
  };
}
