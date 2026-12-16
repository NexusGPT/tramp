import type pg from "pg";
import { registerScopeResolver, scopeResolverOf } from "../../ports/v2/index.js";
import type { ScopeResolver } from "../../ports/v2/index.js";
import { registerWithIntake } from "./intake-seam.js";

/**
 * Registers this part once per process: the scope resolvers of the path ids of its route file that the core's
 * INPUT_ID_RULES do not cover, and its bills handler with svc-intake (intake-seam.ts). The resolver registry keys on
 * the path name alone (until core-seams-v2): a name another part already holds is skipped and said
 * (docs/lanes/svc-bills-intake.md). `lineId` is shared by four route files and is NOT registered here (core seam).
 */
let done = false;
const poolOf = (db: unknown) => (db as { pool: pg.Pool }).pool;

/** A bill of the session's entities. */
const billInScope: ScopeResolver = async ({ id, session, db }) =>
  ((await poolOf(db).query(`SELECT 1 FROM bill WHERE id = $1 AND entity_id = ANY($2::text[])`, [id, session.entityIds])).rowCount ?? 0) > 0;
/** A record with organisation_id: in the session's organisation. */
const inOrganisation = (table: "bill_alert" | "bill_series" | "upload"): ScopeResolver => async ({ id, session, db }) =>
  ((await poolOf(db).query(`SELECT 1 FROM ${table} WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId])).rowCount ?? 0) > 0;

export const SCOPE_RESOLVERS: ReadonlyArray<[string, ScopeResolver]> = [
  ["alertId", inOrganisation("bill_alert")],
  ["seriesId", inOrganisation("bill_series")],
  ["otherBillId", billInScope],
  ["uploadId", inOrganisation("upload")],
];
export const skippedResolvers: string[] = [];

export function registerBillsIntakeArea(): void {
  if (done) return;
  done = true;
  for (const [name, resolver] of SCOPE_RESOLVERS) {
    if (scopeResolverOf(name) === undefined) registerScopeResolver(name, resolver);
    else skippedResolvers.push(name);
  }
  registerWithIntake();
}
