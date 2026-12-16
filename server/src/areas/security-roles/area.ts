import type pg from "pg";
import { dbOf, sessionOf } from "../../core/context.js";
import { withTransaction } from "../../core/database.js";
import type { Session, UseCaseContext } from "../../ports/context.js";
import { ApiFailure } from "../../ports/http.js";
import { readAssignments } from "./policy.js";
import { ensureBuiltInRoles } from "./stores/roles.js";
import type { Assignment } from "./domain/rights.js";

/** What every use case of this area works with: the pool, the caller, the time, the caller's roles. */
export interface Area {
  pool: pg.Pool;
  session: Session;
  organisationId: string;
  now: string;
  assignments: Map<string, Assignment>;
  ctx: UseCaseContext;
}

/**
 * Opens a call of this area: writes the built-in roles of the organisation when missing (R4; one idempotent insert),
 * and reads every person's roles now, for the checks of this call (R19, the people it shows). Nothing is kept.
 */
export async function openArea(ctx: UseCaseContext): Promise<Area> {
  const db = dbOf(ctx);
  const session = sessionOf(ctx);
  await ensureBuiltInRoles(db.pool, session.organisationId);
  const assignments = await readAssignments(db.pool, session.organisationId);
  return { pool: db.pool, session, organisationId: session.organisationId, now: ctx.ports.clock.now(), assignments, ctx };
}

/** After a write of roles or people: the assignments of this call are read again. */
export async function refresh(area: Area): Promise<void> {
  area.assignments = await readAssignments(area.pool, area.organisationId);
}

/** A unique-key violation of Postgres (code 23505) becomes the contract's `conflict`. */
export function conflictOnDuplicate(what: string): (e: unknown) => never {
  return (e: unknown) => {
    if (typeof e === "object" && e !== null && "code" in e && (e as { code: unknown }).code === "23505") throw new ApiFailure("conflict", `${what} already exists`);
    throw e;
  };
}

/** Runs `work` in one transaction (the core's withTransaction). */
export async function tx<T>(area: Area, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  return withTransaction(dbOf(area.ctx), work);
}
