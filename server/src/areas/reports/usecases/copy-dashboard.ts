import type { V2 } from "@tramp/contracts";
import { dbOf, notFound, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { REPORT_NAME_MAX } from "../constants.js";
import { newV2Id, sqlOf } from "../db.js";
import { CopyBody, parseInput } from "../inputs.js";
import { insertDashboard } from "../stores/dashboards.js";
import { insertReport, reportsOf } from "../stores/reports.js";
import { seeDashboard } from "../visibility.js";
import { callOf } from "./context.js";

/**
 * POST /v1/dashboards/{dashboardId}/copy (copyDashboard, REP-03): an independent copy owned by the caller, with
 * copies of every report (new ids, origin `copy`), so editing the copy leaves the original unchanged. Any dashboard
 * the caller may open can be copied, a built-in or a shared one included.
 */
export async function copyDashboard(ctx: UseCaseContext, dashboardId: string, body: unknown): Promise<V2.Dashboard & { reports: V2.Report[] }> {
  const c = callOf(ctx);
  const input = parseInput(CopyBody, body, "body");
  const seen = await seeDashboard(c.pool, c.session, c.today, dashboardId);
  if (seen === null) throw notFound();
  const sources = seen.builtInReports ?? (await reportsOf(c.sql, c.session.organisationId, dashboardId));
  const id = newV2Id("dsh");
  const reports: V2.Report[] = sources.map((r) => ({ ...r, id: newV2Id("rpt"), dashboardId: id, origin: "copy", createdBy: c.session.personId, createdAt: c.now, updatedAt: c.now, version: 0 }));
  const byOld = new Map(sources.map((r, i) => [r.id, reports[i]?.id ?? r.id]));
  const layout = (Array.isArray(seen.dashboard.layout) ? seen.dashboard.layout : []).flatMap((l) => {
    if (typeof l !== "object" || l === null || Array.isArray(l)) return [];
    const next = byOld.get(typeof l.reportId === "string" ? l.reportId : "");
    return next === undefined ? [] : [{ ...l, reportId: next }];
  });
  const dashboard: V2.Dashboard = {
    id,
    organisationId: c.session.organisationId,
    name: input.name ?? `Copy of ${seen.dashboard.name}`.slice(0, REPORT_NAME_MAX),
    kind: "custom",
    builtInKey: null,
    ownerPersonId: c.session.personId,
    layout,
    createdAt: c.now,
    updatedAt: c.now,
    version: 0,
  };
  await withTransaction(dbOf(ctx), async (client) => {
    const sql = sqlOf(client);
    await insertDashboard(sql, dashboard);
    for (const r of reports) await insertReport(sql, r);
  });
  return { ...dashboard, reports };
}
