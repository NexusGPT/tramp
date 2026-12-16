import type pg from "pg";

/**
 * The organisation's own lists for suppliers, set by a finance lead (vendors.md:303, 304, 308): categories, groups
 * and custom fields. Every query names the organisation.
 */
export async function listCategories(pool: pg.Pool, organisationId: string): Promise<Array<{ id: string; name: string | null }>> {
  const r = await pool.query<{ id: string; name: string | null }>(`SELECT id, name FROM supplier_category WHERE organisation_id = $1 ORDER BY name, id`, [organisationId]);
  return r.rows;
}

export async function categoryNamed(pool: pg.Pool, organisationId: string, name: string): Promise<string | null> {
  const r = await pool.query<{ id: string }>(`SELECT id FROM supplier_category WHERE organisation_id = $1 AND lower(name) = lower($2)`, [organisationId, name]);
  return r.rows[0]?.id ?? null;
}

export async function insertCategory(pool: pg.Pool, c: { id: string; organisationId: string; name: string }): Promise<void> {
  await pool.query(`INSERT INTO supplier_category (id, organisation_id, name) VALUES ($1, $2, $3)`, [c.id, c.organisationId, c.name]);
}

export interface GroupRow {
  id: string;
  name: string | null;
  operator: string | null;
  value: string | null;
}

export async function listGroups(pool: pg.Pool, organisationId: string): Promise<GroupRow[]> {
  const r = await pool.query<GroupRow>(`SELECT id, name, operator, value FROM supplier_group WHERE organisation_id = $1 ORDER BY name, id`, [organisationId]);
  return r.rows;
}

export async function insertGroup(pool: pg.Pool, g: GroupRow & { organisationId: string }): Promise<void> {
  await pool.query(`INSERT INTO supplier_group (id, organisation_id, name, operator, value) VALUES ($1, $2, $3, $4, $5)`, [g.id, g.organisationId, g.name, g.operator, g.value]);
}

export async function updateGroup(pool: pg.Pool, organisationId: string, g: GroupRow): Promise<boolean> {
  const r = await pool.query(`UPDATE supplier_group SET name = $3, operator = $4, value = $5 WHERE organisation_id = $1 AND id = $2`, [organisationId, g.id, g.name, g.operator, g.value]);
  return r.rowCount === 1;
}

export async function deleteGroup(pool: pg.Pool, organisationId: string, id: string): Promise<boolean> {
  const r = await pool.query(`DELETE FROM supplier_group WHERE organisation_id = $1 AND id = $2`, [organisationId, id]);
  return r.rowCount === 1;
}

export interface FieldRow {
  id: string;
  name: string;
  description: string | null;
  type: string;
  options: string[] | null;
  expires: boolean;
}

export async function listFields(pool: pg.Pool, organisationId: string): Promise<FieldRow[]> {
  const r = await pool.query<FieldRow>(`SELECT id, name, description, type, options, expires FROM supplier_field WHERE organisation_id = $1 ORDER BY name, id`, [organisationId]);
  return r.rows;
}

export async function insertField(pool: pg.Pool, f: FieldRow & { organisationId: string }): Promise<void> {
  await pool.query(
    `INSERT INTO supplier_field (id, organisation_id, name, description, type, options, expires) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [f.id, f.organisationId, f.name, f.description, f.type, f.options, f.expires],
  );
}

/** A field's type never changes (vendors.md section 7): only its name, description and options do. */
export async function updateField(pool: pg.Pool, organisationId: string, f: Pick<FieldRow, "id" | "name" | "description" | "options">): Promise<boolean> {
  const r = await pool.query(`UPDATE supplier_field SET name = $3, description = $4, options = $5 WHERE organisation_id = $1 AND id = $2`, [organisationId, f.id, f.name, f.description, f.options]);
  return r.rowCount === 1;
}

/** Deleting a field removes all its values (vendors.md section 7). */
export async function deleteField(pool: pg.Pool, organisationId: string, id: string): Promise<boolean> {
  const r = await pool.query(`DELETE FROM supplier_field WHERE organisation_id = $1 AND id = $2`, [organisationId, id]);
  return r.rowCount === 1;
}
