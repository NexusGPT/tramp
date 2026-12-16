import { notFound } from "../../../core/scope.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, refresh, tx } from "../area.js";
import type { Area } from "../area.js";
import { grantProblem } from "../domain/rights.js";
import { areaId } from "../ids.js";
import { bodyOf, idList, optText, text } from "../input.js";
import { deleteRecord, getRecord, insertRecord, listRecords, updateRecord } from "../stores/records.js";
import { requireOwned } from "../owned.js";
import { getRole } from "../stores/roles.js";

/**
 * Groups of people (R3: a person holds the roles of their groups). The members and roles live in the link tables
 * group_person and group_role (migration 0003); a group's answer carries them as `members` and `roles` lists.
 */
export interface GroupView { id: string; organisationId: string; name: string; members: string[]; roles: string[] }

async function linksOf(area: Area, groupIds: string[]): Promise<Map<string, { members: string[]; roles: string[] }>> {
  const out = new Map(groupIds.map((id) => [id, { members: [] as string[], roles: [] as string[] }]));
  for (const r of (await area.pool.query<{ group_id: string; person_id: string }>(`SELECT group_id, person_id FROM group_person WHERE organisation_id = $1 ORDER BY person_id`, [area.organisationId])).rows) out.get(r.group_id)?.members.push(r.person_id);
  for (const r of (await area.pool.query<{ group_id: string; role_id: string }>(`SELECT group_id, role_id FROM group_role WHERE organisation_id = $1 ORDER BY role_id`, [area.organisationId])).rows) out.get(r.group_id)?.roles.push(r.role_id);
  return out;
}

async function view(area: Area, id: string): Promise<GroupView> {
  const g = await getRecord(area.pool, "people_group", area.organisationId, id);
  if (g === null) throw notFound();
  const links = (await linksOf(area, [id])).get(id) ?? { members: [], roles: [] };
  return { id: g.id, organisationId: g.organisationId, name: String(g.name), ...links };
}

/**
 * R3 and R19: a group gives its roles to its members, so naming members OR roles is a grant: every role the group
 * will hold (the new list, else the current one) runs the grant check. Ids of another organisation answer not_found.
 */
async function checkLinks(area: Area, groupId: string | null, members: string[] | null | undefined, roles: string[] | null | undefined): Promise<void> {
  if (members === undefined && roles === undefined) return;
  await requireOwned(area.pool, area.organisationId, "person", members ?? []);
  await requireOwned(area.pool, area.organisationId, "role", roles ?? []);
  const held = roles !== undefined ? roles ?? [] : groupId === null ? [] : ((await linksOf(area, [groupId])).get(groupId)?.roles ?? []);
  for (const id of held) {
    const role = await getRole(area.pool, area.organisationId, id);
    if (role === null) throw notFound();
    const problem = grantProblem(area.assignments.get(area.session.personId) ?? null, role);
    if (problem !== null) throw new ApiFailure("not_allowed", problem);
  }
}

async function writeLinks(area: Area, groupId: string, members: string[] | null | undefined, roles: string[] | null | undefined): Promise<void> {
  if (members === undefined && roles === undefined) return;
  await tx(area, async (client) => {
    if (members !== undefined) {
      await client.query(`DELETE FROM group_person WHERE organisation_id = $1 AND group_id = $2`, [area.organisationId, groupId]);
      await client.query(`INSERT INTO group_person (organisation_id, group_id, person_id) SELECT $1, $2, unnest($3::text[])`, [area.organisationId, groupId, members ?? []]);
    }
    if (roles !== undefined) {
      await client.query(`DELETE FROM group_role WHERE organisation_id = $1 AND group_id = $2`, [area.organisationId, groupId]);
      await client.query(`INSERT INTO group_role (organisation_id, group_id, role_id) SELECT $1, $2, unnest($3::text[])`, [area.organisationId, groupId, roles ?? []]);
    }
  });
}

async function uniqueName(area: Area, name: string, except: string): Promise<void> {
  if ((await listRecords(area.pool, "people_group", area.organisationId, "lower(name) = lower($2) AND id <> $3", [name, except])).length > 0) throw new ApiFailure("conflict", `a group named ${name} already exists`);
}

export async function listGroups(ctx: UseCaseContext): Promise<{ groups: GroupView[] }> {
  const area = await openArea(ctx);
  const rows = await listRecords(area.pool, "people_group", area.organisationId);
  const links = await linksOf(area, rows.map((r) => r.id));
  return { groups: rows.map((g) => ({ id: g.id, organisationId: g.organisationId, name: String(g.name), ...(links.get(g.id) ?? { members: [], roles: [] }) })) };
}

export async function createGroup(ctx: UseCaseContext, raw: unknown): Promise<GroupView> {
  const area = await openArea(ctx);
  const b = bodyOf(raw);
  const name = text(b, "name", { max: 120 });
  const [members, roles] = [idList(b, "members", "per"), idList(b, "roles", "rol")];
  await uniqueName(area, name, "");
  await checkLinks(area, null, members, roles);
  const id = areaId("pgp");
  await insertRecord(area.pool, "people_group", area.organisationId, id, { name });
  await writeLinks(area, id, members, roles);
  await refresh(area);
  return view(area, id);
}

export async function updateGroup(ctx: UseCaseContext, groupId: string, raw: unknown): Promise<GroupView> {
  const area = await openArea(ctx);
  await view(area, groupId);
  const b = bodyOf(raw);
  const name = optText(b, "name", 120);
  if (name === null) throw new ApiFailure("invalid", "name is required");
  if (name !== undefined) await uniqueName(area, name, groupId);
  const [members, roles] = [idList(b, "members", "per"), idList(b, "roles", "rol")];
  await checkLinks(area, groupId, members, roles);
  if (name !== undefined) await updateRecord(area.pool, "people_group", area.organisationId, groupId, { name });
  await writeLinks(area, groupId, members, roles);
  await refresh(area);
  return view(area, groupId);
}

export async function deleteGroup(ctx: UseCaseContext, groupId: string): Promise<{ id: string; deleted: true }> {
  const area = await openArea(ctx);
  await view(area, groupId);
  await tx(area, async (client) => {
    await client.query(`DELETE FROM group_person WHERE organisation_id = $1 AND group_id = $2`, [area.organisationId, groupId]);
    await client.query(`DELETE FROM group_role WHERE organisation_id = $1 AND group_id = $2`, [area.organisationId, groupId]);
    await deleteRecord(client, "people_group", area.organisationId, groupId);
  });
  await refresh(area);
  return { id: groupId, deleted: true };
}
