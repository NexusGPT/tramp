import type { CoreDatabase } from "../../core/database.js";
import { registerScopeResolver } from "../../ports/v2/index.js";
import type { ScopeResolver } from "../../ports/v2/index.js";
import { readEvent } from "./events.js";
import { visibleTo } from "./list-activity.js";
import { factsOf } from "./records.js";

/**
 * The scope resolver of {eventId} (server/src/ports/v2 seam 2): the core asks it BEFORE the right check, so an event
 * of another organisation or outside the caller's entities answers 404 like a missing one, whatever the caller's role.
 * Registered once per process, from the route file (a named import, so the drift test's scratch copy rewrites it).
 */
function isDatabase(db: unknown): db is CoreDatabase {
  return typeof db === "object" && db !== null && "pool" in db;
}

let registered = false;

/** Registers the {eventId} resolver once per process; the route file calls it at every build of the app. */
export function registerActivityScope(): void {
  if (registered) return;
  registered = true;
  registerScopeResolver("eventId", resolveEvent);
}

const resolveEvent: ScopeResolver = async ({ id, session, db }) => {
  if (!isDatabase(db) || !/^evt_[0-9a-z]{6,40}$/.test(id)) return false;
  const row = await readEvent(db.pool, session.organisationId, id);
  if (row === null) return false;
  const facts = (await factsOf(db.pool, session.organisationId, [row.record_id])).get(row.record_id);
  return visibleTo(session, facts);
};
