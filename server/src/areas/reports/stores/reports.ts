import type { V2 } from "@tramp/contracts";
import { brusselsDateTime } from "../../../ports/clock.js";
import type { Sql } from "../db.js";

/** The `report` table of migration 0003. */
interface ReportRowDb {
  id: string;
  organisation_id: string;
  dashboard_id: string;
  title: string;
  definition: unknown;
  origin: "person" | "template" | "ai" | "copy";
  created_by: string;
  created_at: Date;
  updated_at: Date;
  version: string;
}

const COLS = "id, organisation_id, dashboard_id, title, definition, origin, created_by, created_at, updated_at, version::text AS version";

function reportOf(r: ReportRowDb): V2.Report {
  return {
    id: r.id,
    organisationId: r.organisation_id,
    dashboardId: r.dashboard_id,
    title: r.title,
    definition: r.definition as V2.Report["definition"],
    origin: r.origin,
    createdBy: r.created_by,
    createdAt: brusselsDateTime(r.created_at),
    updatedAt: brusselsDateTime(r.updated_at),
    version: Number(r.version),
  };
}

export async function findReport(sql: Sql, organisationId: string, id: string): Promise<V2.Report | null> {
  const rows = await sql<ReportRowDb>(`SELECT ${COLS} FROM report WHERE id = $1 AND organisation_id = $2`, [id, organisationId]);
  return rows[0] === undefined ? null : reportOf(rows[0]);
}

export async function reportsOf(sql: Sql, organisationId: string, dashboardId: string): Promise<V2.Report[]> {
  const rows = await sql<ReportRowDb>(`SELECT ${COLS} FROM report WHERE organisation_id = $1 AND dashboard_id = $2 ORDER BY created_at, id`, [organisationId, dashboardId]);
  return rows.map(reportOf);
}

export async function insertReport(sql: Sql, r: V2.Report): Promise<void> {
  await sql(
    `INSERT INTO report (id, organisation_id, dashboard_id, title, definition, origin, created_by, created_at, updated_at, version)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8::timestamptz, $9::timestamptz, $10)`,
    [r.id, r.organisationId, r.dashboardId, r.title, JSON.stringify(r.definition), r.origin, r.createdBy, r.createdAt, r.updatedAt, r.version],
  );
}

/** Writes title and definition when the stored version is still `version`; null on a lost race. */
export async function updateReportRow(sql: Sql, r: { id: string; organisationId: string; title: string; definition: unknown; version: number; at: string }): Promise<V2.Report | null> {
  const rows = await sql<ReportRowDb>(
    `UPDATE report SET title = $3, definition = $4::jsonb, updated_at = $5::timestamptz, version = version + 1
      WHERE id = $1 AND organisation_id = $2 AND version = $6 RETURNING ${COLS}`,
    [r.id, r.organisationId, r.title, JSON.stringify(r.definition), r.at, r.version],
  );
  return rows[0] === undefined ? null : reportOf(rows[0]);
}

export async function deleteReportRow(sql: Sql, organisationId: string, id: string): Promise<void> {
  await sql(`DELETE FROM report WHERE id = $1 AND organisation_id = $2`, [id, organisationId]);
}

/** Deletes every report of a dashboard; answers how many went (REP-02: the delete dialog counts them). */
export async function deleteReportsOf(sql: Sql, organisationId: string, dashboardId: string): Promise<number> {
  const rows = await sql<{ id: string }>(`DELETE FROM report WHERE organisation_id = $1 AND dashboard_id = $2 RETURNING id`, [organisationId, dashboardId]);
  return rows.length;
}
