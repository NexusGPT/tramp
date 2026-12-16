import { notFound } from "../../../core/scope.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, tx } from "../area.js";
import type { Area } from "../area.js";
import { areaId } from "../ids.js";
import { bodyOf, optId, optText, text } from "../input.js";
import { getRecord, insertRecord, listRecords, updateRecord } from "../stores/records.js";
import type { Rec } from "../stores/records.js";

/** Departments and locations (security-roles.md section 5): a name unique in the organisation, archived never deleted. */
async function found(area: Area, table: "department" | "location", id: string): Promise<Rec> {
  const r = await getRecord(area.pool, table, area.organisationId, id);
  if (r === null) throw notFound();
  return r;
}

async function uniqueName(area: Area, table: "department" | "location", name: string, except: string | null): Promise<void> {
  const same = await listRecords(area.pool, table, area.organisationId, "lower(name) = lower($2) AND id <> $3", [name, except ?? ""]);
  if (same.length > 0) throw new ApiFailure("conflict", `a ${table} named ${name} already exists`);
}

async function entityOfOrganisation(area: Area, entityId: string): Promise<void> {
  const ok = await area.pool.query(`SELECT 1 FROM entity WHERE organisation_id = $1 AND id = $2`, [area.organisationId, entityId]);
  if (ok.rowCount === 0) throw notFound();
}

export async function listDepartments(ctx: UseCaseContext): Promise<{ departments: Rec[] }> {
  const area = await openArea(ctx);
  return { departments: await listRecords(area.pool, "department", area.organisationId) };
}

export async function getDepartment(ctx: UseCaseContext, id: string): Promise<Rec> {
  return found(await openArea(ctx), "department", id);
}

export async function createDepartment(ctx: UseCaseContext, raw: unknown): Promise<Rec> {
  const area = await openArea(ctx);
  const b = bodyOf(raw);
  const name = text(b, "name", { max: 120 });
  await uniqueName(area, "department", name, null);
  return insertRecord(area.pool, "department", area.organisationId, areaId("dep"), { name, costCentreCode: optText(b, "costCentreCode", 40) ?? null, source: "hand" });
}

export async function updateDepartment(ctx: UseCaseContext, id: string, raw: unknown): Promise<Rec> {
  const area = await openArea(ctx);
  await found(area, "department", id);
  const b = bodyOf(raw);
  const name = optText(b, "name", 120);
  if (name === null) throw new ApiFailure("invalid", "name is required");
  if (name !== undefined) await uniqueName(area, "department", name, id);
  const next: Record<string, unknown> = {};
  if (name !== undefined) next.name = name;
  const code = optText(b, "costCentreCode", 40);
  if (code !== undefined) next.costCentreCode = code;
  return (await updateRecord(area.pool, "department", area.organisationId, id, next)) ?? found(area, "department", id);
}

export async function archiveDepartment(ctx: UseCaseContext, id: string): Promise<Rec> {
  const area = await openArea(ctx);
  const d = await found(area, "department", id);
  if (d.archivedAt !== null) return d;
  return (await updateRecord(area.pool, "department", area.organisationId, id, { archivedAt: area.now })) ?? d;
}

export async function listLocations(ctx: UseCaseContext, query: unknown): Promise<{ locations: Rec[] }> {
  const area = await openArea(ctx);
  const entityId = optId(bodyOf(query), "entityId", "ent");
  const where = typeof entityId === "string" ? ["entity_id = $2", [entityId]] as const : ["TRUE", []] as const;
  return { locations: await listRecords(area.pool, "location", area.organisationId, where[0], [...where[1]]) };
}

export async function getLocation(ctx: UseCaseContext, id: string): Promise<Rec> {
  return found(await openArea(ctx), "location", id);
}

export async function createLocation(ctx: UseCaseContext, raw: unknown): Promise<Rec> {
  const area = await openArea(ctx);
  const b = bodyOf(raw);
  const name = text(b, "name", { max: 120 });
  const entityId = optId(b, "entityId", "ent");
  if (typeof entityId !== "string") throw new ApiFailure("invalid", "entityId is required");
  await entityOfOrganisation(area, entityId);
  await uniqueName(area, "location", name, null);
  return insertRecord(area.pool, "location", area.organisationId, areaId("loc"), { name, entityId, source: "hand" });
}

/** Moving a location to another entity rewrites the home entity of its people in the same transaction (section 5). */
export async function updateLocation(ctx: UseCaseContext, id: string, raw: unknown): Promise<Rec> {
  const area = await openArea(ctx);
  const before = await found(area, "location", id);
  const b = bodyOf(raw);
  const name = optText(b, "name", 120);
  if (name === null) throw new ApiFailure("invalid", "name is required");
  if (name !== undefined) await uniqueName(area, "location", name, id);
  const entityId = optId(b, "entityId", "ent");
  if (entityId === null) throw new ApiFailure("invalid", "a location keeps an entity");
  if (entityId !== undefined) await entityOfOrganisation(area, entityId);
  const next: Record<string, unknown> = { ...(name === undefined ? {} : { name }), ...(entityId === undefined ? {} : { entityId }) };
  const moved = entityId !== undefined && entityId !== before.entityId;
  return tx(area, async (client) => {
    const after = await updateRecord(client, "location", area.organisationId, id, next);
    if (moved) await client.query(`UPDATE person SET home_entity_id = $3 WHERE organisation_id = $1 AND location_id = $2`, [area.organisationId, id, entityId]);
    return after ?? before;
  });
}
