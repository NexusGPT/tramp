import type { V2 } from "@tramp/contracts";
import { dbOf, notFound, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newV2Id, sqlOf } from "../db.js";
import { checkDefinition, parseDefinition } from "../definition.js";
import { parseInput, SaveReportBody } from "../inputs.js";
import { insertDashboard, placeReport } from "../stores/dashboards.js";
import { insertReport } from "../stores/reports.js";
import { mayEdit, seeDashboard } from "../visibility.js";
import { callOf } from "./context.js";

/**
 * POST /v1/reports (saveReport, REP-01): stores a checked definition as a `report` on one of the caller's own
 * dashboards, or on a new one named `newDashboardName`, in one transaction, and places it in the layout. A report
 * that was only run is never stored: after a reload it is gone (REP-01's second half).
 */
export async function saveReport(ctx: UseCaseContext, body: unknown, origin: V2.Report["origin"] = "person"): Promise<V2.Report> {
  const c = callOf(ctx);
  const input = parseInput(SaveReportBody, body, "body");
  const definition = parseDefinition(input.definition);
  checkDefinition(definition);
  let dashboard: V2.Dashboard | null = null;
  if (input.dashboardId !== undefined) {
    const seen = await seeDashboard(c.pool, c.session, c.today, input.dashboardId);
    if (seen === null) throw notFound();
    if (!mayEdit(seen.seat)) throw new ApiFailure("not_allowed", "a report is saved only on a dashboard of your own");
  } else {
    dashboard = {
      id: newV2Id("dsh"),
      organisationId: c.session.organisationId,
      name: input.newDashboardName ?? input.title,
      kind: "custom",
      builtInKey: null,
      ownerPersonId: c.session.personId,
      layout: [],
      createdAt: c.now,
      updatedAt: c.now,
      version: 0,
    };
  }
  const dashboardId = dashboard?.id ?? input.dashboardId ?? "";
  const report: V2.Report = {
    id: newV2Id("rpt"),
    organisationId: c.session.organisationId,
    dashboardId,
    title: input.title,
    definition,
    origin,
    createdBy: c.session.personId,
    createdAt: c.now,
    updatedAt: c.now,
    version: 0,
  };
  await withTransaction(dbOf(ctx), async (client) => {
    const sql = sqlOf(client);
    if (dashboard !== null) await insertDashboard(sql, dashboard);
    await insertReport(sql, report);
    await placeReport(sql, c.session.organisationId, dashboardId, report.id, c.now);
  });
  return report;
}
