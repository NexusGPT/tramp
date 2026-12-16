import type { RouteHandler } from "../../../ports/index.js";
import { copyDashboard } from "../usecases/copy-dashboard.js";
import { createDashboard } from "../usecases/create-dashboard.js";
import { deleteDashboard } from "../usecases/delete-dashboard.js";
import { drillReport } from "../usecases/drill-report.js";
import { exportApAging } from "../usecases/export-ap-aging.js";
import { exportReport } from "../usecases/export-report.js";
import { getApAging } from "../usecases/get-ap-aging.js";
import { getReportCatalogue, listReportTemplates } from "../usecases/get-catalogue.js";
import { getDashboard } from "../usecases/get-dashboard.js";
import { listDashboards } from "../usecases/list-dashboards.js";
import { copyReport } from "../usecases/copy-report.js";
import { deleteReport } from "../usecases/delete-report.js";
import { getReport } from "../usecases/get-report.js";
import { updateReport } from "../usecases/update-report.js";
import { runReport } from "../usecases/run-report.js";
import { saveReport } from "../usecases/save-report.js";
import { updateDashboard } from "../usecases/update-dashboard.js";
import { handle, param } from "./handlers.js";

/** The report engine, dashboards and reports (docs/spec/dashboards.md section 6, rows REP-01 to REP-08, REP-17, REP-28). */
export const REPORT_ROUTES: Readonly<Record<string, RouteHandler>> = {
  "GET /v1/reports/catalogue": handle(() => getReportCatalogue()),
  "POST /v1/reports/run": handle((ctx, q) => runReport(ctx, q.body)),
  "POST /v1/reports/drill": handle((ctx, q) => drillReport(ctx, q.body)),
  "POST /v1/reports/export": handle((ctx, q) => exportReport(ctx, q.body)),
  "GET /v1/report-templates": handle(() => listReportTemplates()),
  "GET /v1/dashboards": handle((ctx) => listDashboards(ctx)),
  "POST /v1/dashboards": handle((ctx, q) => createDashboard(ctx, q.body), 201),
  "GET /v1/dashboards/{dashboardId}": handle((ctx, q) => getDashboard(ctx, param(q, "dashboardId"))),
  "PATCH /v1/dashboards/{dashboardId}": handle((ctx, q) => updateDashboard(ctx, param(q, "dashboardId"), q.body)),
  "DELETE /v1/dashboards/{dashboardId}": handle((ctx, q) => deleteDashboard(ctx, param(q, "dashboardId"))),
  "POST /v1/dashboards/{dashboardId}/copy": handle((ctx, q) => copyDashboard(ctx, param(q, "dashboardId"), q.body)),
  "POST /v1/reports": handle((ctx, q) => saveReport(ctx, q.body), 201),
  "GET /v1/reports/{reportId}": handle((ctx, q) => getReport(ctx, param(q, "reportId"))),
  "PATCH /v1/reports/{reportId}": handle((ctx, q) => updateReport(ctx, param(q, "reportId"), q.body)),
  "DELETE /v1/reports/{reportId}": handle((ctx, q) => deleteReport(ctx, param(q, "reportId"))),
  "POST /v1/reports/{reportId}/copy": handle((ctx, q) => copyReport(ctx, param(q, "reportId"), q.body)),
  "GET /v1/reports/ap-aging": handle((ctx, q) => getApAging(ctx, q.query)),
  "GET /v1/reports/ap-aging/zip": handle((ctx, q) => exportApAging(ctx, q.query)),
};
