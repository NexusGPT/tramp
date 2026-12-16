import type { V2 } from "@tramp/contracts";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { reportsOf } from "../stores/reports.js";
import { mayEdit, seeDashboard } from "../visibility.js";
import { callOf } from "./context.js";

export interface DashboardDetail {
  dashboard: V2.Dashboard;
  reports: V2.Report[];
  /** A shared or built-in dashboard is read-only (section 7 "Sharing"). */
  readOnly: boolean;
  /** For a shared one: whose view it shows (section 7 "What I can see" / "Their own permissions"). */
  sharedBy: { personId: string; accessMode: "sender_view" | "own_permissions" } | null;
}

/** GET /v1/dashboards/{dashboardId} (getDashboard): the dashboard, its reports, the read-only flag. */
export async function getDashboard(ctx: UseCaseContext, dashboardId: string): Promise<DashboardDetail> {
  const c = callOf(ctx);
  const seen = await seeDashboard(c.pool, c.session, c.today, dashboardId);
  if (seen === null) throw notFound();
  const reports = seen.builtInReports ?? (await reportsOf(c.sql, c.session.organisationId, dashboardId));
  return {
    dashboard: seen.dashboard,
    reports,
    readOnly: !mayEdit(seen.seat),
    sharedBy: seen.seat.kind === "shared" ? { personId: seen.seat.share.sharedBy, accessMode: seen.seat.share.accessMode } : null,
  };
}
