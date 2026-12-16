import type pg from "pg";
import { dbOf } from "../../../core/context.js";
import { newId } from "../../../core/ids.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, refresh, tx } from "../area.js";
import type { Area } from "../area.js";
import { requireGrant, requireScopeGrant } from "./grant.js";
import { bodyOf, email, idList, oneOf, optBool, optId, optText, text } from "../input.js";
import type { Body } from "../input.js";
import { writePersonColumns, writeScope } from "../stores/people.js";
import { requireOwned } from "../owned.js";
import { builtInRoleId, getRole } from "../stores/roles.js";
import { markInvited, sendInviteMail } from "./invite-mail.js";
import { viewsOf } from "./people-view.js";
import type { PersonView } from "./people-view.js";
import { readPeople } from "../stores/people.js";

/** docs/spec/security-roles.md section 6 invitePeople: up to 500 invite bodies in one call. */
const MAX_INVITES = 500;

interface Invite { name: string; email: string; baseRoleId: string | null; externalFirm: string | null; entityIds: string[] | null; reportsTo: string | null; draft: boolean }

/** One invite body; `preset: "external_firm"` (SEC-33) is the accountant role with the firm's name on the person. */
function inviteOf(area: Area, b: Body): Invite {
  const preset = oneOf(b, "preset", ["external_firm"] as const);
  const externalFirm = optText(b, "externalFirm", 120) ?? null;
  if (preset === "external_firm" && externalFirm === null) throw new ApiFailure("invalid", "the external firm preset needs externalFirm");
  const baseRoleId = optId(b, "baseRoleId", "rol") ?? (preset === "external_firm" ? builtInRoleId(area.organisationId, "accountant") : null);
  const entityIds = idList(b, "entityIds", "ent") ?? null;
  if (entityIds !== null && entityIds.length === 0) throw new ApiFailure("invalid", "a limit keeps at least one entity");
  return { name: text(b, "name", { max: 120 }), email: email(b, "email"), baseRoleId, externalFirm, entityIds, reportsTo: optId(b, "reportsTo", "per") ?? null, draft: optBool(b, "draft") ?? false };
}

async function saveOne(area: Area, client: pg.PoolClient, inv: Invite): Promise<string> {
  const existing = (await client.query<{ id: string; status: string }>(`SELECT id, status FROM person WHERE organisation_id = $1 AND lower(email) = lower($2) FOR UPDATE`, [area.organisationId, inv.email])).rows[0];
  if (existing !== undefined && existing.status !== "removed") throw new ApiFailure("conflict", `${inv.email} is already in the organisation`);
  const id = existing?.id ?? newId("person");
  await requireOwned(client, area.organisationId, "role", [inv.baseRoleId]);
  await requireOwned(client, area.organisationId, "person", [inv.reportsTo]);
  const base = inv.baseRoleId === null ? null : await getRole(client, area.organisationId, inv.baseRoleId);
  if (base !== null && base.kind !== "base") throw new ApiFailure("invalid", `${base.name} is not a base role`);
  // R19: an invite gives only roles, rights and entities the inviter holds; no base role means version 1's member rights.
  requireGrant(area, base);
  requireScopeGrant(area, inv.entityIds);
  const v1Role = base?.builtIn === "accountant" && inv.entityIds === null ? "accountant" : "member";
  const status = inv.draft ? "draft" : "invited";
  if (existing === undefined) {
    await client.query(`INSERT INTO person (id, organisation_id, name, role, whole_organisation, email, status, created_at) VALUES ($1, $2, $3, $4, true, $5, $6, $7)`, [id, area.organisationId, inv.name, v1Role, inv.email, status, area.now]);
  } else {
    await client.query(`UPDATE person SET name = $3, role = $4, status = $5 WHERE organisation_id = $1 AND id = $2`, [area.organisationId, id, inv.name, v1Role, status]);
  }
  await writeScope(client, area.organisationId, id, inv.entityIds);
  const cols: Record<string, unknown> = {};
  if (base !== null) cols.base_role_id = base.id;
  if (inv.externalFirm !== null) cols.external_firm = inv.externalFirm;
  if (inv.reportsTo !== null) cols.reports_to = inv.reportsTo;
  await writePersonColumns(client, area.organisationId, id, cols);
  return id;
}

/** POST /v1/people/bulk (SEC-33, SEC-41): all or nothing; an email already in the organisation answers conflict. */
export async function invitePeople(ctx: UseCaseContext, raw: unknown): Promise<{ id: string; people: PersonView[] }> {
  const area = await openArea(ctx);
  const list = bodyOf(raw).people;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_INVITES) throw new ApiFailure("invalid", `people must hold 1 to ${MAX_INVITES} invites`);
  const invites = list.map((x) => inviteOf(area, bodyOf(x)));
  const emails = invites.map((i) => i.email);
  if (new Set(emails).size !== emails.length) throw new ApiFailure("invalid", "an email appears twice in the list");
  const ids = await tx(area, async (client) => {
    const out: string[] = [];
    for (const i of invites) out.push(await saveOne(area, client, i));
    return out;
  });
  const sent = invites.filter((i) => !i.draft);
  if (sent.length > 0) await markInvited(dbOf(ctx), area.organisationId, ids.filter((_id, k) => !invites[k]?.draft), area.now);
  for (const i of sent) await sendInviteMail(dbOf(ctx), ctx.ports, area.organisationId, i.email);
  await refresh(area);
  return { id: ids[0] ?? "", people: await viewsOf(area, await readPeople(area.pool, area.organisationId, ids)) };
}
