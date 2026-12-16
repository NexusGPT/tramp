import { registerRolePolicy } from "../../core/access.js";
import { registerScopeResolver } from "../../ports/v2/index.js";
import type { ScopeResolver } from "../../ports/v2/index.js";
import type pg from "pg";
import { handBillFallback } from "./hand-bill.js";
import { setFallbackHandler } from "./handlers.js";
import { intakeSql } from "./store.js";

/**
 * What this area plugs into the core seams (docs/DIGEST-V2.md "Seams of the service"), once per process: imported by
 * server/src/routes/v2-intake.ts and by this area's jobs.ts, whichever loads first.
 * 1. Right: `use_extension` is every active person's (extension.md section 6: "every role but none for a removed
 *    person"); the narrow version 2 default would refuse a member. A policy for this one word, abstaining on the
 *    rest, until svc-security-roles registers the role policy that reads each person's role (it then decides first
 *    if it registers first; this one only ever answers for `use_extension`).
 * 2. Scope: the path ids {clientId} and {intakeAddressId}.
 * 3. The bills fallback of the hand-over seam (hand-bill.ts).
 */
let done = false;

const poolOf = (db: unknown): pg.Pool => (db as { pool: pg.Pool }).pool;

/** An install is in scope when it belongs to the session's organisation; the use case then keeps it to its person. */
const clientInScope: ScopeResolver = async ({ id, session, db }) =>
  (await intakeSql(poolOf(db))(`SELECT 1 FROM client_install WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId])).length > 0;

/** An address is in scope when its entity is, or, for the shared address of the organisation (no entity), when the session sees the whole organisation. */
const addressInScope: ScopeResolver = async ({ id, session, db }) => {
  const rows = await intakeSql(poolOf(db))<{ entity_id: string | null }>(`SELECT entity_id FROM intake_address WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId]);
  const row = rows[0];
  if (row === undefined) return false;
  return row.entity_id === null ? session.access.scope.kind === "organisation" : session.entityIds.includes(row.entity_id);
};

export function registerIntakeArea(): void {
  if (done) return;
  done = true;
  registerRolePolicy({ name: "intake.use_extension", order: 10, decide: ({ action }) => (action === "use_extension" ? "allow" : "abstain") });
  registerScopeResolver("clientId", clientInScope);
  registerScopeResolver("intakeAddressId", addressInScope);
  setFallbackHandler("bills", handBillFallback);
}
