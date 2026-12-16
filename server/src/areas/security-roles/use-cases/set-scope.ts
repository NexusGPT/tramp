import { notFound } from "../../../core/scope.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, refresh, tx } from "../area.js";
import { ALWAYS_WHOLE } from "../domain/built-in-roles.js";
import { bodyOf, idList } from "../input.js";
import { readPerson, writeScope } from "../stores/people.js";
import { getRole } from "../stores/roles.js";
import { personViewOf } from "./people-view.js";
import type { PersonView } from "./people-view.js";

/**
 * PUT /v1/people/{personId}/scope (R7, SEC-39): `{ entityIds: null }` = every entity, else at least one entity id of
 * this organisation. Only a member or a person whose base role is limitable may be limited; an owner, admin, finance
 * lead, accountant or IT admin always sees all. The scope is the one the core reads for every record of every area
 * (person_entity, docs/CONTRACT.md), so a movement of an entity outside it answers 404 exactly like a missing one.
 */
export async function setScope(ctx: UseCaseContext, personId: string, raw: unknown): Promise<PersonView> {
  const area = await openArea(ctx);
  const b = bodyOf(raw);
  if (!("entityIds" in b)) throw new ApiFailure("invalid", "entityIds is required: null for every entity, or a list");
  const entityIds = idList(b, "entityIds", "ent") ?? null;
  if (entityIds !== null && entityIds.length === 0) throw new ApiFailure("invalid", "a limit keeps at least one entity");
  const person = await readPerson(area.pool, area.organisationId, personId);
  if (person === null) throw notFound();
  // R19: a caller limited to some entities never gives the whole organisation (the core checks named entities are theirs).
  if (entityIds === null && area.session.access.scope.kind !== "organisation") throw new ApiFailure("not_allowed", "you do not see every entity yourself");
  if (entityIds !== null) {
    const base = person.baseRoleId === null ? null : await getRole(area.pool, area.organisationId, person.baseRoleId);
    const addOns = await Promise.all(person.addOns.map((a) => getRole(area.pool, area.organisationId, a.roleId)));
    // R7: a member, or a person holding a custom (scopable) role on a base that is not always whole, may be limited.
    const limitable = base === null ? person.v1Role === "member" : base.builtIn === "member" || addOns.some((r) => r?.scopable === true);
    if (!limitable || person.owner || (ALWAYS_WHOLE as readonly string[]).includes(base?.builtIn ?? "")) {
      throw new ApiFailure("invalid", `${base?.name ?? person.v1Role} always sees every entity (R7)`);
    }
    const known = await area.pool.query<{ id: string }>(`SELECT id FROM entity WHERE organisation_id = $1 AND id = ANY($2::text[])`, [area.organisationId, entityIds]);
    if (known.rows.length !== entityIds.length) throw new ApiFailure("invalid", "an entity of the list is not of this organisation");
  }
  await tx(area, async (client) => {
    // Version 1's column keeps "a limited person is a member" (CHECK role = 'member' OR whole_organisation); the role policy decides the rest.
    if (entityIds !== null && person.v1Role !== "member") await client.query(`UPDATE person SET role = 'member' WHERE organisation_id = $1 AND id = $2`, [area.organisationId, personId]);
    await writeScope(client, area.organisationId, personId, entityIds);
  });
  await refresh(area);
  return personViewOf(area, personId);
}
