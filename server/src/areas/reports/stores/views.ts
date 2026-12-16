import type pg from "pg";
import { asStore, requireStore, sqlOf } from "../db.js";
import type { View } from "../views.js";

/** The `saved_view` table of migration 0003: one snake_case column per field, jsonb for the shapes. */
const COLS = "id, organisation_id, owner_person_id, table_key, surface, name, built_in, filters, date_filters, sort, group_by, columns, column_widths, is_default";

function viewOf(r: Record<string, unknown>): View {
  return {
    id: String(r.id), organisationId: String(r.organisation_id), ownerPersonId: (r.owner_person_id as string | null) ?? null, tableKey: String(r.table_key),
    surface: r.surface as View["surface"], name: String(r.name), builtIn: r.built_in === true, filters: (r.filters as unknown[]) ?? [],
    dateFilters: (r.date_filters as unknown[]) ?? [], sort: r.sort ?? null, groupBy: (r.group_by as unknown[]) ?? [], columns: (r.columns as unknown[]) ?? [],
    columnWidths: (r.column_widths as Record<string, number>) ?? {}, isDefault: r.is_default === true,
  };
}

const values = (v: View): unknown[] => [
  v.id, v.organisationId, v.ownerPersonId, v.tableKey, v.surface, v.name, v.builtIn, JSON.stringify(v.filters), JSON.stringify(v.dateFilters),
  JSON.stringify(v.sort), JSON.stringify(v.groupBy), JSON.stringify(v.columns), JSON.stringify(v.columnWidths), v.isDefault,
];

export async function ownViews(pool: pg.Pool, organisationId: string, personId: string, tableKey: string, surface: string): Promise<View[]> {
  await requireStore(pool, "saved_view");
  const rows = await sqlOf(pool)<Record<string, unknown>>(
    `SELECT ${COLS} FROM saved_view WHERE organisation_id = $1 AND owner_person_id = $2 AND table_key = $3 AND surface = $4 ORDER BY name, id`,
    [organisationId, personId, tableKey, surface],
  );
  return rows.map(viewOf);
}

export async function findOwnView(pool: pg.Pool, organisationId: string, personId: string, id: string): Promise<View | null> {
  await requireStore(pool, "saved_view");
  const rows = await sqlOf(pool)<Record<string, unknown>>(`SELECT ${COLS} FROM saved_view WHERE id = $1 AND organisation_id = $2 AND owner_person_id = $3`, [id, organisationId, personId]);
  return rows[0] === undefined ? null : viewOf(rows[0]);
}

/** Writes a view; a default view clears the owner's other default of the same table first (one default per table). */
export async function writeView(client: pg.PoolClient, v: View, isNew: boolean): Promise<void> {
  const sql = sqlOf(client);
  if (v.isDefault) {
    await sql(`UPDATE saved_view SET is_default = false WHERE organisation_id = $1 AND owner_person_id = $2 AND table_key = $3 AND surface = $4 AND id <> $5 AND is_default`, [v.organisationId, v.ownerPersonId, v.tableKey, v.surface, v.id]);
  }
  const casts = ["", "", "", "", "", "", "", "::jsonb", "::jsonb", "::jsonb", "::jsonb", "::jsonb", "::jsonb", ""];
  if (isNew) {
    await asStore("saved_view", () => sql(`INSERT INTO saved_view (${COLS}) VALUES (${casts.map((c, i) => `$${i + 1}${c}`).join(", ")})`, values(v)));
    return;
  }
  const sets = COLS.split(", ").slice(1).map((col, i) => `${col} = $${i + 2}${casts[i + 1] ?? ""}`).join(", ");
  await asStore("saved_view", () => sql(`UPDATE saved_view SET ${sets} WHERE id = $1`, values(v)));
}

export async function deleteViewRow(pool: pg.Pool, id: string): Promise<void> {
  await sqlOf(pool)(`DELETE FROM saved_view WHERE id = $1`, [id]);
}
