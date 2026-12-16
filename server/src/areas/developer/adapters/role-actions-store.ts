import type pg from "pg";

/**
 * THE one place this part reads and writes `role` (security-roles.md owns it; svc-security-roles offers no exported
 * functions in this part's base yet): the AI access of each role is a view over `role.actions` (developer-platform.md
 * 5.12, ruled 15 Dec 2026). When svc-security-roles exports its role functions, only this file changes.
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

export interface RoleActions { id: string; name: string; actions: string[]; fixedActions: string[] }

export async function rolesOf(db: Db, organisationId: string, lock = false): Promise<RoleActions[]> {
  const res = await db.query<{ id: string; name: string; actions: string[]; fixed_actions: string[] | null }>(
    `SELECT id, name, actions, fixed_actions FROM role WHERE organisation_id = $1 ORDER BY name, id${lock ? " FOR UPDATE" : ""}`,
    [organisationId],
  );
  return res.rows.map((r) => ({ id: r.id, name: r.name, actions: r.actions, fixedActions: r.fixed_actions ?? [] }));
}

export async function setRoleActions(db: Db, organisationId: string, roleId: string, actions: string[]): Promise<void> {
  await db.query(`UPDATE role SET actions = $3 WHERE organisation_id = $1 AND id = $2`, [organisationId, roleId, actions]);
}
