import { dbOf, sessionOf } from "../../core/index.js";
import { ApiFailure } from "../../ports/http.js";
import type { Session, UseCaseContext } from "../../ports/index.js";
import { readEvents } from "./events.js";
import type { ReadRow } from "./events.js";
import { actionsOfKind } from "./kinds.js";
import { decodeCursor, encodeCursor, parseActivityQuery } from "./query.js";
import { factsOf, namesOf } from "./records.js";
import type { RecordFacts } from "./records.js";
import { idsToName, ownItemOf, searchTextOf, viewOf } from "./view.js";
import type { EventView } from "./view.js";

/** Rows read per batch while a page fills, and the most batches one call reads (5,000 rows), so a call stays bounded. */
export const ACTIVITY_BATCH = 200;
export const ACTIVITY_MAX_BATCHES = 25;

/**
 * R1 on the log: a row whose record belongs to an entity is shown only when that entity is in the person's scope; a
 * row of the organisation itself (a person, the organisation, a role) only to a person who sees the whole organisation.
 */
export function visibleTo(session: Session, facts: RecordFacts | undefined): boolean {
  const entityId = facts?.entityId ?? null;
  if (entityId !== null) return session.entityIds.includes(entityId);
  return session.access.scope.kind === "organisation";
}

/**
 * GET /v1/activity (SEC-22, SEC-24): every logged event of the caller's scope, newest first, filtered; a page of
 * pageSize rows and the cursor of the next page (null when the log has no more rows).
 */
export async function listActivity(ctx: UseCaseContext, rawQuery: unknown): Promise<{ events: EventView[]; nextCursor: string | null }> {
  const session = sessionOf(ctx);
  const pool = dbOf(ctx).pool;
  const q = parseActivityQuery(rawQuery);
  if (q.from !== undefined && q.to !== undefined && q.from > q.to) {
    throw new ApiFailure("invalid", "from comes after to", { fields: [{ path: "/from", problem: "after to" }] });
  }
  const base = {
    organisationId: session.organisationId,
    actions: q.kind === undefined ? null : actionsOfKind(q.kind),
    actor: q.actor ?? null,
    affectedPerson: q.affectedPerson ?? null,
    from: q.from ?? null,
    to: q.to ?? null,
    limit: ACTIVITY_BATCH,
  };
  const kept: Array<{ row: ReadRow; facts: RecordFacts | undefined }> = [];
  let after = q.cursor === undefined ? null : decodeCursor(q.cursor);
  let exhausted = false;
  for (let batch = 0; batch < ACTIVITY_MAX_BATCHES && kept.length < q.pageSize && !exhausted; batch++) {
    const rows = await readEvents(pool, { ...base, after });
    const facts = await factsOf(pool, session.organisationId, rows.map((r) => r.record_id));
    const needle = q.q?.toLowerCase();
    const names = needle === undefined ? null : await namesOf(pool, session.organisationId, idsToName(rows, facts));
    for (const row of rows) {
      after = { atMicros: row.atMicros, id: row.id };
      const f = facts.get(row.record_id);
      if (!visibleTo(session, f) || (q.entityId !== undefined && f?.entityId !== q.entityId)) continue;
      if (q.ownItem !== undefined && ownItemOf(row, f) !== q.ownItem) continue;
      if (needle !== undefined && names !== null && !searchTextOf(viewOf(row, f, names), row.detail).includes(needle)) continue;
      kept.push({ row, facts: f });
      if (kept.length === q.pageSize) break;
    }
    exhausted = rows.length < ACTIVITY_BATCH && kept.length < q.pageSize;
  }
  const factMap = new Map(kept.flatMap(({ row, facts }): Array<[string, RecordFacts]> => (facts === undefined ? [] : [[row.record_id, facts]])));
  const names = await namesOf(pool, session.organisationId, idsToName(kept.map((k) => k.row), factMap));
  return {
    events: kept.map(({ row, facts }) => viewOf(row, facts, names)),
    nextCursor: exhausted || after === null ? null : encodeCursor(after),
  };
}
