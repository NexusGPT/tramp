import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, refresh, tx } from "../area.js";
import { areaId } from "../ids.js";
import { bodyOf, optId } from "../input.js";
import { insertRecord, listRecords } from "../stores/records.js";
import type { Rec } from "../stores/records.js";
import { readPeople } from "../stores/people.js";
import { builtInRoleId } from "../stores/roles.js";
import { personViewOf } from "./people-view.js";
import type { PersonView } from "./people-view.js";

/**
 * POST /v1/organisation/closure (SEC-50): an admin asks; a SECOND admin confirms (its confirm route is not in the route
 * table yet). One waiting closure at a time. tramp never moves money: closing only stops the organisation's work.
 */
export async function createClosure(ctx: UseCaseContext): Promise<Rec> {
  const area = await openArea(ctx);
  const waiting = await listRecords(area.pool, "organisation_closure", area.organisationId, "state = 'waiting'");
  if (waiting.length > 0) throw new ApiFailure("conflict", "a closure is already waiting for a second admin");
  return insertRecord(area.pool, "organisation_closure", area.organisationId, areaId("clo"), { askedBy: area.session.personId, askedAt: area.now, state: "waiting" });
}

/**
 * POST /v1/organisation/owner (R9): `{ personId }`, an active admin of the organisation, becomes the owner; the old
 * owner keeps the admin role. Only the owner reaches here (route action transfer_ownership, held by the owner only).
 */
export async function transferOwnership(ctx: UseCaseContext, raw: unknown): Promise<PersonView> {
  const area = await openArea(ctx);
  const personId = optId(bodyOf(raw), "personId", "per");
  if (typeof personId !== "string") throw new ApiFailure("invalid", "personId is required");
  if (area.assignments.get(area.session.personId)?.owner !== true) throw new ApiFailure("not_allowed", "only the owner hands ownership over");
  if (personId === area.session.personId) throw new ApiFailure("invalid", "you are already the owner");
  const admin = builtInRoleId(area.organisationId, "admin");
  const target = (await readPeople(area.pool, area.organisationId, [personId]))[0];
  if (target === undefined || target.status !== "active" || target.baseRoleId !== admin) throw new ApiFailure("invalid", "the new owner must be an active admin");
  await tx(area, async (client) => {
    await client.query(`UPDATE person SET owner = false, base_role_id = $2 WHERE organisation_id = $1 AND owner = true`, [area.organisationId, admin]);
    await client.query(`UPDATE person SET owner = true, base_role_id = $3 WHERE organisation_id = $1 AND id = $2`, [area.organisationId, personId, builtInRoleId(area.organisationId, "owner")]);
  });
  await refresh(area);
  return personViewOf(area, personId);
}
