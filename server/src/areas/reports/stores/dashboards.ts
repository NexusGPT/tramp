import type { V2 } from "@tramp/contracts";
import { brusselsDateTime } from "../../../ports/clock.js";
import type { Sql } from "../db.js";

/** The `dashboard` table of migration 0003 (generator convention: snake_case columns, every column present). */
interface DashboardRowDb {
  id: string;
  organisation_id: string;
  name: string;
  kind: "custom" | "built_in";
  built_in_key: string | null;
  owner_person_id: string | null;
  layout: unknown;
  created_at: Date;
  updated_at: Date;
  version: string;
}

export type LayoutItem = { reportId: string; x: number; y: number; w: number; h: number };

const COLS = "id, organisation_id, name, kind, built_in_key, owner_person_id, layout, created_at, updated_at, version::text AS version";

function dashboardOf(r: DashboardRowDb): V2.Dashboard {
  return {
    id: r.id,
    organisationId: r.organisation_id,
    name: r.name,
    kind: r.kind,
    builtInKey: r.built_in_key,
    ownerPersonId: r.owner_person_id,
    layout: (r.layout ?? []) as V2.Dashboard["layout"],
    createdAt: brusselsDateTime(r.created_at),
    updatedAt: brusselsDateTime(r.updated_at),
    version: Number(r.version),
  };
}

export async function findDashboard(sql: Sql, organisationId: string, id: string): Promise<V2.Dashboard | null> {
  const rows = await sql<DashboardRowDb>(`SELECT ${COLS} FROM dashboard WHERE id = $1 AND organisation_id = $2`, [id, organisationId]);
  return rows[0] === undefined ? null : dashboardOf(rows[0]);
}

export async function dashboardsOwnedBy(sql: Sql, organisationId: string, personId: string): Promise<V2.Dashboard[]> {
  const rows = await sql<DashboardRowDb>(`SELECT ${COLS} FROM dashboard WHERE organisation_id = $1 AND owner_person_id = $2 AND kind = 'custom' ORDER BY created_at, id`, [organisationId, personId]);
  return rows.map(dashboardOf);
}

export async function dashboardsByIds(sql: Sql, organisationId: string, ids: readonly string[]): Promise<V2.Dashboard[]> {
  if (ids.length === 0) return [];
  const rows = await sql<DashboardRowDb>(`SELECT ${COLS} FROM dashboard WHERE organisation_id = $1 AND id = ANY($2::text[]) ORDER BY created_at, id`, [organisationId, [...ids]]);
  return rows.map(dashboardOf);
}

export async function insertDashboard(sql: Sql, d: V2.Dashboard): Promise<void> {
  await sql(
    `INSERT INTO dashboard (id, organisation_id, name, kind, built_in_key, owner_person_id, layout, created_at, updated_at, version)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz, $9::timestamptz, $10)`,
    [d.id, d.organisationId, d.name, d.kind, d.builtInKey, d.ownerPersonId, JSON.stringify(d.layout), d.createdAt, d.updatedAt, d.version],
  );
}

/** Writes name and layout when the stored version is still `version`; answers the new row, or null on a lost race. */
export async function updateDashboardRow(sql: Sql, d: { id: string; organisationId: string; name: string; layout: unknown; version: number; at: string }): Promise<V2.Dashboard | null> {
  const rows = await sql<DashboardRowDb>(
    `UPDATE dashboard SET name = $3, layout = $4::jsonb, updated_at = $5::timestamptz, version = version + 1
      WHERE id = $1 AND organisation_id = $2 AND version = $6 RETURNING ${COLS}`,
    [d.id, d.organisationId, d.name, JSON.stringify(d.layout), d.at, d.version],
  );
  return rows[0] === undefined ? null : dashboardOf(rows[0]);
}

export async function deleteDashboardRow(sql: Sql, organisationId: string, id: string): Promise<void> {
  await sql(`DELETE FROM dashboard WHERE id = $1 AND organisation_id = $2`, [id, organisationId]);
}

/** Places a new report at the bottom of the layout (two cards a row); bumps the version. */
export async function placeReport(sql: Sql, organisationId: string, dashboardId: string, reportId: string, at: string): Promise<void> {
  await sql(
    `UPDATE dashboard SET layout = layout || jsonb_build_array(jsonb_build_object('reportId', $3::text, 'x', (jsonb_array_length(layout) % 2) * 6,
       'y', (jsonb_array_length(layout) / 2) * 4, 'w', 6, 'h', 4)), updated_at = $4::timestamptz, version = version + 1
      WHERE id = $1 AND organisation_id = $2`,
    [dashboardId, organisationId, reportId, at],
  );
}

/** Takes a deleted report out of its dashboard's layout; bumps the version. */
export async function unplaceReport(sql: Sql, organisationId: string, dashboardId: string, reportId: string, at: string): Promise<void> {
  await sql(
    `UPDATE dashboard SET layout = COALESCE((SELECT jsonb_agg(item) FROM jsonb_array_elements(layout) item WHERE item->>'reportId' <> $3), '[]'::jsonb),
       updated_at = $4::timestamptz, version = version + 1 WHERE id = $1 AND organisation_id = $2`,
    [dashboardId, organisationId, reportId, at],
  );
}
