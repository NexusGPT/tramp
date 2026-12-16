import { z } from "zod";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { areaId } from "../domain/constants.js";
import { callOf, parsed, withTransaction } from "./common.js";

/**
 * Approval limits per people group (approval_limit: one per group, set by a person or imported from a CSV of
 * `groupId,cents,currency` lines), the owners of a dimension (approver_owner: the head of a department, a location, a
 * project or a cost centre).
 */
const GROUP = z.string().regex(/^pgp_[0-9a-z]{6,40}$/);
const Money = z.object({ cents: z.number().int().min(0), currency: z.string().regex(/^[A-Z]{3}$/) }).strict();
const OwnerBody = z.object({ dimension: z.enum(["department_head", "location_head", "project", "cost_centre"]), value: z.string().trim().min(1).max(120), personId: z.string().regex(/^per_[0-9a-z]{6,40}$/) }).strict();
const OwnerQuery = z.object({ dimension: OwnerBody.shape.dimension.optional(), value: z.string().optional(), personId: z.string().optional() }).strict();
const LIMIT_COLS = `group_id AS "groupId", json_build_object('cents', limit_cents, 'currency', limit_currency) AS "limit", source`;

async function upsertLimit(q: { query: (t: string, v: unknown[]) => Promise<unknown> }, org: string, groupId: string, m: z.infer<typeof Money>, source: "person" | "import") {
  await q.query(`DELETE FROM approval_limit WHERE organisation_id = $1 AND group_id = $2`, [org, groupId]);
  await q.query(`INSERT INTO approval_limit (id, organisation_id, group_id, limit_cents, limit_currency, source) VALUES ($1, $2, $3, $4, $5, $6)`, [areaId("limit"), org, groupId, m.cents, m.currency, source]);
}
async function groupExists(q: { query: (t: string, v: unknown[]) => Promise<{ rowCount: number | null }> }, org: string, groupId: string) {
  return ((await q.query(`SELECT 1 FROM people_group WHERE id = $1 AND organisation_id = $2`, [groupId, org])).rowCount ?? 0) > 0;
}

export async function listLimits(ctx: UseCaseContext) {
  const { session, db } = callOf(ctx);
  return { items: (await db.pool.query(`SELECT ${LIMIT_COLS} FROM approval_limit WHERE organisation_id = $1 ORDER BY group_id`, [session.organisationId])).rows };
}
export async function setLimit(ctx: UseCaseContext, groupId: string, rawBody: unknown) {
  const { limit } = parsed(z.object({ limit: Money }).strict(), rawBody, "body");
  const { session, db } = callOf(ctx);
  await withTransaction(db, (client) => upsertLimit(client, session.organisationId, groupId, limit, "person"));
  return { id: groupId, groupId, limit, source: "person" };
}
export async function clearLimit(ctx: UseCaseContext, groupId: string) {
  const { session, db } = callOf(ctx);
  const r = await db.pool.query(`DELETE FROM approval_limit WHERE organisation_id = $1 AND group_id = $2`, [session.organisationId, groupId]);
  return { id: groupId, groupId, cleared: (r.rowCount ?? 0) > 0 };
}
/** CSV text, one `groupId,cents,currency` per line; every line checked before any write (all or nothing). */
export async function importLimits(ctx: UseCaseContext, rawBody: unknown) {
  const { csv } = parsed(z.object({ csv: z.string().min(1).max(200_000) }).strict(), rawBody, "body");
  const { session, db } = callOf(ctx);
  const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "" && !l.startsWith("groupId"));
  const rows = lines.map((l, i) => {
    const [groupId, cents, currency] = l.split(",").map((x) => x.trim());
    const g = GROUP.safeParse(groupId);
    const m = Money.safeParse({ cents: Number(cents), currency });
    if (!g.success || !m.success) throw new ApiFailure("invalid", `line ${i + 1} is not groupId,cents,currency`, { fields: [{ path: `/body/csv/${i + 1}`, problem: l.slice(0, 80) }] });
    return { groupId: g.data, limit: m.data };
  });
  await withTransaction(db, async (client) => {
    for (const r of rows) {
      if (!(await groupExists(client, session.organisationId, r.groupId))) throw new ApiFailure("invalid", `no people group ${r.groupId}`, { fields: [{ path: "/body/csv", problem: r.groupId }] });
      await upsertLimit(client, session.organisationId, r.groupId, r.limit, "import");
    }
  });
  return { id: rows[0]?.groupId ?? "none", imported: rows.length };
}

export async function listOwners(ctx: UseCaseContext, rawQuery: unknown) {
  const q = parsed(OwnerQuery, rawQuery, "query");
  const { session, db } = callOf(ctx);
  const r = await db.pool.query(
    `SELECT id, dimension, value, person_id AS "personId" FROM approver_owner WHERE organisation_id = $1 AND ($2::text IS NULL OR dimension = $2) AND ($3::text IS NULL OR value = $3) AND ($4::text IS NULL OR person_id = $4) ORDER BY dimension, value`,
    [session.organisationId, q.dimension ?? null, q.value ?? null, q.personId ?? null],
  );
  return { items: r.rows };
}
/** One owner per dimension and value: the new one replaces the old. */
export async function setOwners(ctx: UseCaseContext, rawBody: unknown) {
  const b = parsed(OwnerBody, rawBody, "body");
  const { session, db } = callOf(ctx);
  const id = areaId("owner");
  await withTransaction(db, async (client) => {
    await client.query(`DELETE FROM approver_owner WHERE organisation_id = $1 AND dimension = $2 AND value = $3`, [session.organisationId, b.dimension, b.value]);
    await client.query(`INSERT INTO approver_owner (id, organisation_id, dimension, value, person_id) VALUES ($1, $2, $3, $4, $5)`, [id, session.organisationId, b.dimension, b.value, b.personId]);
  });
  return { id, ...b };
}

