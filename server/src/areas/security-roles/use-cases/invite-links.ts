import { createHash } from "node:crypto";
import { randomBody } from "../../../core/ids.js";
import { notFound } from "../../../core/scope.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, tx } from "../area.js";
import type { Area } from "../area.js";
import { requireGrant, requireScopeGrant } from "./grant.js";
import { areaId } from "../ids.js";
import { bodyOf, idList, optId } from "../input.js";
import { getRecord, insertRecord, listRecords, updateRecord } from "../stores/records.js";
import type { Rec } from "../stores/records.js";
import { requireOwned } from "../owned.js";
import { getRole } from "../stores/roles.js";

/** The answer of create and rotate: `id` is the link's (the core files it in the event log). */
type Issued = { id: string; link: LinkView; token: string; path: string };

/** An invite link's token: 32 random lowercase letters or digits, kept only as its SHA-256 (never stored, never logged). */
export const TOKEN = /^[a-z0-9]{32}$/;
export const sha256 = (token: string): string => createHash("sha256").update(token).digest("hex");

/** The link as an admin sees it: the presets, never the token's hash. */
export type LinkView = Omit<Rec, "tokenSha256">;
const viewOf = (r: Rec): LinkView => {
  const { tokenSha256: _hidden, ...rest } = r;
  return rest as LinkView;
};

async function presetsOf(area: Area, raw: unknown): Promise<Record<string, unknown>> {
  const b = bodyOf(raw);
  const roleId = optId(b, "roleId", "rol") ?? null;
  const [departmentId, locationId, reportsTo] = [optId(b, "departmentId", "dep") ?? null, optId(b, "locationId", "loc") ?? null, optId(b, "reportsTo", "per") ?? null];
  await requireOwned(area.pool, area.organisationId, "role", [roleId]);
  await requireOwned(area.pool, area.organisationId, "department", [departmentId]);
  await requireOwned(area.pool, area.organisationId, "location", [locationId]);
  await requireOwned(area.pool, area.organisationId, "person", [reportsTo]);
  const role = roleId === null ? null : await getRole(area.pool, area.organisationId, roleId);
  if (roleId !== null && (role === null || role.kind !== "base")) throw new ApiFailure("invalid", "roleId must be a base role");
  // H19 (R19): an invite link never gives admin, whoever makes it.
  if (role !== null && (role.builtIn === "admin" || role.builtIn === "owner")) throw new ApiFailure("invalid", `an invite link never gives ${role.name}`);
  // R19: a link gives only roles, rights and entities its maker holds; no role means version 1's member rights, and no
  // entity means every entity (join.ts).
  requireGrant(area, role);
  const entityIds = idList(b, "entityIds", "ent") ?? [];
  requireScopeGrant(area, entityIds);
  const known = await area.pool.query(`SELECT id FROM entity WHERE organisation_id = $1 AND id = ANY($2::text[])`, [area.organisationId, entityIds]);
  if (known.rowCount !== entityIds.length) throw new ApiFailure("invalid", "an entity of the list is not of this organisation");
  return { roleId, departmentId, locationId, reportsTo, entityIds };
}

async function issue(area: Area, presets: Record<string, unknown>, client?: import("pg").PoolClient): Promise<Issued> {
  const token = randomBody(32);
  const link = await insertRecord(client ?? area.pool, "invite_link", area.organisationId, areaId("invk"), { ...presets, tokenSha256: sha256(token), state: "active", createdBy: area.session.personId });
  return { id: link.id, link: viewOf(link), token, path: `/join/${token}` };
}

async function active(area: Area, id: string): Promise<Rec> {
  const link = await getRecord(area.pool, "invite_link", area.organisationId, id);
  if (link === null || link.state !== "active") throw notFound();
  return link;
}

export async function listInviteLinks(ctx: UseCaseContext): Promise<{ links: LinkView[] }> {
  const area = await openArea(ctx);
  return { links: (await listRecords(area.pool, "invite_link", area.organisationId, "state = 'active'")).map(viewOf) };
}

/** POST /v1/invite-links: the token is in this answer only. */
export async function createInviteLink(ctx: UseCaseContext, raw: unknown): Promise<Issued> {
  const area = await openArea(ctx);
  return issue(area, await presetsOf(area, raw));
}

export async function deleteInviteLink(ctx: UseCaseContext, id: string): Promise<LinkView> {
  const area = await openArea(ctx);
  await active(area, id);
  const after = await updateRecord(area.pool, "invite_link", area.organisationId, id, { state: "deleted" });
  if (after === null) throw notFound();
  return viewOf(after);
}

/** POST /v1/invite-links/{id}/rotate: the old token stops at once (state rotated); a new link keeps the presets. */
export async function rotateInviteLink(ctx: UseCaseContext, id: string): Promise<Issued> {
  const area = await openArea(ctx);
  const old = await active(area, id);
  // A rotation issues the grant again, by this caller: the same R19 checks as a new link.
  requireGrant(area, typeof old.roleId === "string" ? await getRole(area.pool, area.organisationId, old.roleId) : null);
  requireScopeGrant(area, Array.isArray(old.entityIds) ? (old.entityIds as string[]) : []);
  return tx(area, async (client) => {
    await updateRecord(client, "invite_link", area.organisationId, id, { state: "rotated" });
    const { roleId, departmentId, locationId, reportsTo, entityIds } = old;
    return issue(area, { roleId, departmentId, locationId, reportsTo, entityIds }, client);
  });
}
