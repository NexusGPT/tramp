import { randomBody } from "../../../core/ids.js";
import type { CoreDatabase } from "../../../core/index.js";
import { ScimError, scimUserOf } from "../scim.js";
import type { PersonRow } from "../scim.js";
import { endEverySession } from "../stores/person-store.js";

/**
 * The SCIM user requests (SEC-51, SEC-55), each in the token's organisation only. A person the provider creates is
 * `invited` as a member of the whole organisation, managed by SCIM; "active": false deactivates (`inactive`),
 * true reactivates; DELETE deactivates too (the removal waits SCIM_REMOVAL_WAIT_DAYS, svc-security-roles).
 * The person table is read and written by the same columns as version 1's invite.
 */
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
const SELECT = `SELECT id, name, email, status FROM person WHERE organisation_id = $1`;

async function one(db: CoreDatabase, org: string, id: string): Promise<PersonRow> {
  const p = (await db.pool.query<PersonRow>(`${SELECT} AND id = $2 AND status <> 'removed'`, [org, id])).rows[0];
  if (!p) throw new ScimError(404, `no user ${id}`);
  return p;
}

function nameOf(body: Record<string, unknown>, fallback: string): string {
  const n = body["name"] as Record<string, unknown> | undefined;
  const joined = [n?.["givenName"], n?.["familyName"]].filter((x) => typeof x === "string" && x.length > 0).join(" ");
  const name = typeof n?.["formatted"] === "string" && n["formatted"].length > 0 ? n["formatted"] : joined || fallback;
  return String(name).slice(0, 120);
}

export async function listUsers(db: CoreDatabase, org: string, query: Record<string, unknown>): Promise<Record<string, unknown>> {
  const filter = typeof query["filter"] === "string" ? /^userName eq "([^"]+)"$/i.exec(query["filter"]) : null;
  if (typeof query["filter"] === "string" && filter === null) throw new ScimError(400, "only the filter userName eq \"...\" is supported", "invalidFilter");
  const start = Math.max(1, Number(query["startIndex"] ?? 1) || 1);
  const count = Math.min(200, Math.max(0, Number(query["count"] ?? 100) || 0));
  const rows = (await db.pool.query<PersonRow>(`${SELECT} AND status <> 'removed' AND ($2::text IS NULL OR lower(email) = lower($2)) ORDER BY created_at, id`, [org, filter?.[1] ?? null])).rows;
  const page = rows.slice(start - 1, start - 1 + count);
  return { schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"], totalResults: rows.length, startIndex: start, itemsPerPage: page.length, Resources: page.map(scimUserOf) };
}

export async function getUser(db: CoreDatabase, org: string, id: string): Promise<Record<string, unknown>> {
  return scimUserOf(await one(db, org, id));
}

export async function createUser(db: CoreDatabase, org: string, body: Record<string, unknown>, now: string): Promise<Record<string, unknown>> {
  const email = typeof body["userName"] === "string" ? body["userName"].trim().toLowerCase() : "";
  if (!EMAIL.test(email)) throw new ScimError(400, "userName is the person's email", "invalidValue");
  if ((await db.pool.query(`${SELECT} AND lower(email) = $2 AND status <> 'removed'`, [org, email])).rowCount) throw new ScimError(409, `${email} already exists`, "uniqueness");
  const id = `per_${randomBody(20)}`;
  const active = body["active"] !== false;
  await db.pool.query(
    `INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at, managed_by) VALUES ($1, $2, $3, $4, $5, 'member', true, $6, 'scim')`,
    [id, org, nameOf(body, email), email, active ? "invited" : "inactive", now],
  );
  return getUser(db, org, id);
}

/** PUT (all fields) and PATCH (replace operations, or a plain object of fields): name and active. */
export async function changeUser(db: CoreDatabase, org: string, id: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const p = await one(db, org, id);
  const ops = Array.isArray(body["Operations"]) ? (body["Operations"] as Array<Record<string, unknown>>) : null;
  const fields: Record<string, unknown> = ops === null ? body : {};
  for (const op of ops ?? []) {
    if (String(op["op"]).toLowerCase() !== "replace") throw new ScimError(400, "only replace operations are supported", "invalidSyntax");
    if (typeof op["path"] === "string") fields[op["path"]] = op["value"];
    else if (typeof op["value"] === "object" && op["value"] !== null) Object.assign(fields, op["value"]);
  }
  const status = fields["active"] === false ? "inactive" : fields["active"] === true && p.status === "inactive" ? "active" : p.status;
  await db.pool.query(`UPDATE person SET name = $3, status = $4 WHERE id = $1 AND organisation_id = $2`, [id, org, fields["name"] ? nameOf(fields, p.name) : p.name, status]);
  // F4, H4: a deactivated person keeps no session (and no sign-in opens one: person-store isActive, core/session.ts)
  if (status === "inactive" && p.status !== "inactive") await endEverySession(db, p.email);
  return getUser(db, org, id);
}

export async function deleteUser(db: CoreDatabase, org: string, id: string): Promise<Record<string, unknown>> {
  return changeUser(db, org, id, { active: false });
}
