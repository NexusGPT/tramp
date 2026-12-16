import { createHash } from "node:crypto";
import type pg from "pg";
import { BUILT_IN_ROLES } from "../domain/built-in-roles.js";
import type { RoleFacts } from "../domain/rights.js";

/** A row of table `role` (migration 0003), every query filtered on the caller's organisation. */
export interface RoleRow extends RoleFacts {
  organisationId: string;
  description: string | null;
  scopable: boolean;
  createdBy: string | null;
}

type Db = pg.Pool | pg.PoolClient;
const COLS = `id, organisation_id, name, description, kind, built_in, base_roles_allowed, actions, fixed_actions, scopable, created_by`;
interface Raw {
  id: string; organisation_id: string; name: string; description: string | null; kind: "base" | "add_on"; built_in: string | null;
  base_roles_allowed: string[] | null; actions: string[]; fixed_actions: string[] | null; scopable: boolean; created_by: string | null;
}
const rowOf = (r: Raw): RoleRow => ({
  id: r.id, organisationId: r.organisation_id, name: r.name, description: r.description, kind: r.kind, builtIn: r.built_in,
  basesAllowed: r.base_roles_allowed, actions: r.actions, fixedActions: r.fixed_actions ?? [], scopable: r.scopable, createdBy: r.created_by,
});

/** The id of a built-in role in one organisation: rol_ + its key + 10 hex characters of the organisation id. */
export function builtInRoleId(organisationId: string, key: string): string {
  return `rol_${key.replace(/_/g, "")}${createHash("sha256").update(organisationId).digest("hex").slice(0, 10)}`;
}

/** Writes the built-in roles of R4 an organisation does not hold yet (the seed of section 5 `role`), in ONE insert. */
export async function ensureBuiltInRoles(db: Db, organisationId: string): Promise<void> {
  const values: unknown[] = [];
  const rows = BUILT_IN_ROLES.map((r, i) => {
    values.push(builtInRoleId(organisationId, r.key), organisationId, r.name, r.kind, r.key, r.basesAllowed, r.actions, r.fixedActions, r.scopable);
    const at = i * 9;
    return `($${at + 1}, $${at + 2}, $${at + 3}, NULL, $${at + 4}, $${at + 5}, $${at + 6}::text[], $${at + 7}::text[], $${at + 8}::text[], $${at + 9}, NULL)`;
  });
  await db.query(`INSERT INTO role (${COLS}) VALUES ${rows.join(", ")} ON CONFLICT (id) DO NOTHING`, values);
}

export async function listRoles(db: Db, organisationId: string): Promise<RoleRow[]> {
  return (await db.query<Raw>(`SELECT ${COLS} FROM role WHERE organisation_id = $1 ORDER BY built_in IS NULL, name, id`, [organisationId])).rows.map(rowOf);
}

export async function getRole(db: Db, organisationId: string, id: string): Promise<RoleRow | null> {
  const r = (await db.query<Raw>(`SELECT ${COLS} FROM role WHERE organisation_id = $1 AND id = $2`, [organisationId, id])).rows[0];
  return r === undefined ? null : rowOf(r);
}

export async function roleByName(db: Db, organisationId: string, name: string): Promise<RoleRow | null> {
  const r = (await db.query<Raw>(`SELECT ${COLS} FROM role WHERE organisation_id = $1 AND lower(name) = lower($2)`, [organisationId, name])).rows[0];
  return r === undefined ? null : rowOf(r);
}

export async function insertRole(db: Db, r: Omit<RoleRow, "fixedActions"> & { fixedActions: string[] }): Promise<void> {
  await db.query(`INSERT INTO role (${COLS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, [
    r.id, r.organisationId, r.name, r.description, r.kind, r.builtIn, r.basesAllowed, r.actions, r.fixedActions, r.scopable, r.createdBy,
  ]);
}

export async function updateRoleRow(db: Db, organisationId: string, id: string, next: { name: string; description: string | null; actions: string[] }): Promise<void> {
  await db.query(`UPDATE role SET name = $3, description = $4, actions = $5 WHERE organisation_id = $1 AND id = $2`, [organisationId, id, next.name, next.description, next.actions]);
}

export async function deleteRoleRow(db: Db, organisationId: string, id: string): Promise<void> {
  await db.query(`DELETE FROM role WHERE organisation_id = $1 AND id = $2`, [organisationId, id]);
}

/** The people who hold a role: as base role, as add-on, or through a group. */
export async function holdersOf(db: pg.Pool, organisationId: string, roleId: string): Promise<Array<{ id: string; name: string }>> {
  const q = `SELECT p.id, p.name FROM person p WHERE p.organisation_id = $1 AND p.status <> 'removed' AND p.id IN (
      SELECT id FROM person WHERE organisation_id = $1 AND base_role_id = $2
      UNION SELECT person_id FROM person_role WHERE organisation_id = $1 AND role_id = $2
      UNION SELECT gp.person_id FROM group_role gr JOIN group_person gp ON gp.group_id = gr.group_id WHERE gr.organisation_id = $1 AND gr.role_id = $2
    ) ORDER BY p.name`;
  return (await db.query<{ id: string; name: string }>(q, [organisationId, roleId])).rows;
}
