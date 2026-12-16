import type { V2 } from "@tramp/contracts";
import type pg from "pg";
import type { Session } from "../../ports/index.js";
import { builtInDashboards, isBuiltInDashboardId, isBuiltInReportId } from "./builtins.js";
import { sqlOf } from "./db.js";
import { findDashboard } from "./stores/dashboards.js";
import { findReport } from "./stores/reports.js";
import { liveShareTo } from "./stores/shares.js";
import type { Share } from "./stores/shares.js";

/**
 * Who may open a dashboard or a report (docs/spec/dashboards.md W1 "built-in, mine, shared with me"; section 7
 * "Sharing"): its owner, a recipient of a live share (read-only), anyone of the organisation for a built-in one.
 * Anything else is not_found, the same answer as a dashboard that does not exist.
 */
export type Seat = { kind: "owner" } | { kind: "built_in" } | { kind: "shared"; share: Share };

export interface SeenDashboard {
  dashboard: V2.Dashboard;
  seat: Seat;
  /** A built-in dashboard carries its reports here; a stored one reads them from the report table. */
  builtInReports: V2.Report[] | null;
}

export async function seeDashboard(pool: pg.Pool, session: Session, today: string, id: string): Promise<SeenDashboard | null> {
  if (isBuiltInDashboardId(id)) {
    const b = builtInDashboards(session.organisationId, today).find((x) => x.dashboard.id === id);
    return b === undefined ? null : { dashboard: b.dashboard, seat: { kind: "built_in" }, builtInReports: b.reports };
  }
  const dashboard = await findDashboard(sqlOf(pool), session.organisationId, id);
  if (dashboard === null) return null;
  if (dashboard.ownerPersonId === session.personId) return { dashboard, seat: { kind: "owner" }, builtInReports: null };
  const share = await liveShareTo(pool, session.organisationId, "dashboard", id, session.personId);
  return share === null ? null : { dashboard, seat: { kind: "shared", share }, builtInReports: null };
}

export interface SeenReport {
  report: V2.Report;
  seat: Seat;
}

export async function seeReport(pool: pg.Pool, session: Session, today: string, id: string): Promise<SeenReport | null> {
  if (isBuiltInReportId(id)) {
    const report = builtInDashboards(session.organisationId, today).flatMap((b) => b.reports).find((r) => r.id === id);
    return report === undefined ? null : { report, seat: { kind: "built_in" } };
  }
  const report = await findReport(sqlOf(pool), session.organisationId, id);
  if (report === null) return null;
  const onDashboard = await seeDashboard(pool, session, today, report.dashboardId);
  if (onDashboard !== null) return { report, seat: onDashboard.seat };
  const share = await liveShareTo(pool, session.organisationId, "report", id, session.personId);
  return share === null ? null : { report, seat: { kind: "shared", share } };
}

/** Only the owner changes a dashboard or its reports; a shared or built-in one is read-only (section 7). */
export function mayEdit(seat: Seat): boolean {
  return seat.kind === "owner";
}
