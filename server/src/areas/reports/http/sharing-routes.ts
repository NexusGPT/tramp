import type { RouteHandler } from "../../../ports/index.js";
import { createScheduledExport } from "../usecases/create-scheduled-export.js";
import { createShare } from "../usecases/create-share.js";
import { evalExcelFormula, getExcelData } from "../usecases/excel.js";
import { createExportTarget, deleteExportTarget, listExportTargets, testExportTarget } from "../usecases/export-targets.js";
import { listShares } from "../usecases/list-shares.js";
import { decideInsight, listInsights } from "../usecases/insight-routes.js";
import { notBuiltHere } from "../usecases/not-built.js";
import { removeShare } from "../usecases/remove-share.js";
import { previewExport, runExportNow } from "../usecases/run-export-now.js";
import { deleteScheduledExport, getScheduledExport, listExportRuns, listScheduledExports, updateScheduledExport } from "../usecases/scheduled-export-crud.js";
import { listSoftwareApps, mapSoftwareApp } from "../usecases/software-app-routes.js";
import { createView, deleteView, listViews, updateView } from "../usecases/view-routes.js";
import { handle, param } from "./handlers.js";

/** Sharing, scheduled exports, targets, the Excel add-in, and the requests not built this round (section 6). */
export const SHARING_ROUTES: Readonly<Record<string, RouteHandler>> = {
  "GET /v1/shares": handle((ctx, q) => listShares(ctx, q.query)),
  "POST /v1/shares": handle((ctx, q) => createShare(ctx, q.body), 201),
  "DELETE /v1/shares/{shareId}": handle((ctx, q) => removeShare(ctx, param(q, "shareId"))),
  "GET /v1/scheduled-exports": handle((ctx) => listScheduledExports(ctx)),
  "POST /v1/scheduled-exports": handle((ctx, q) => createScheduledExport(ctx, q.body), 201),
  "POST /v1/scheduled-exports/preview": handle((ctx, q) => previewExport(ctx, q.body)),
  "GET /v1/scheduled-exports/{exportId}": handle((ctx, q) => getScheduledExport(ctx, param(q, "exportId"))),
  "PATCH /v1/scheduled-exports/{exportId}": handle((ctx, q) => updateScheduledExport(ctx, param(q, "exportId"), q.body)),
  "DELETE /v1/scheduled-exports/{exportId}": handle((ctx, q) => deleteScheduledExport(ctx, param(q, "exportId"))),
  "POST /v1/scheduled-exports/{exportId}/run": handle((ctx, q) => runExportNow(ctx, param(q, "exportId"))),
  "GET /v1/scheduled-exports/{exportId}/runs": handle((ctx, q) => listExportRuns(ctx, param(q, "exportId"), q.query)),
  "GET /v1/export-targets": handle((ctx) => listExportTargets(ctx)),
  "POST /v1/export-targets": handle((ctx, q) => createExportTarget(ctx, q.body), 201),
  "POST /v1/export-targets/{targetId}/test": handle((ctx, q) => testExportTarget(ctx, param(q, "targetId"))),
  "DELETE /v1/export-targets/{targetId}": handle((ctx, q) => deleteExportTarget(ctx, param(q, "targetId"))),
  "GET /v1/excel/data/{dataType}": handle((ctx, q) => getExcelData(ctx, param(q, "dataType"), q.query)),
  "POST /v1/excel/formula": handle((ctx, q) => evalExcelFormula(ctx, q.body)),
  "GET /v1/views": handle((ctx, q) => listViews(ctx, q.query)),
  "POST /v1/views": handle((ctx, q) => createView(ctx, q.body), 201),
  "PATCH /v1/views/{viewId}": handle((ctx, q) => updateView(ctx, param(q, "viewId"), q.body)),
  "DELETE /v1/views/{viewId}": handle((ctx, q) => deleteView(ctx, param(q, "viewId"))),
  "GET /v1/insights": handle((ctx, q) => listInsights(ctx, q.query)),
  "POST /v1/insights/{insightId}/decision": handle((ctx, q) => decideInsight(ctx, param(q, "insightId"), q.body)),
  "GET /v1/software-apps": handle((ctx) => listSoftwareApps(ctx)),
  "PATCH /v1/software-apps/{appId}": handle((ctx, q) => mapSoftwareApp(ctx, param(q, "appId"), q.body)),
  "GET /v1/warehouse": handle(notBuiltHere("getWarehouse", "REP-24", "warehouse_credential", "needs the `reporting` schema of read-only views and its row-level security, a migration step (REP-24, handoff)")),
  "POST /v1/warehouse/credentials": handle(notBuiltHere("createWarehouseCredential", "REP-24", "warehouse_credential", "needs the `reporting` schema of read-only views and its row-level security, a migration step (REP-24, handoff)")),
  "DELETE /v1/warehouse/credentials/{credentialId}": handle(notBuiltHere("deleteWarehouseCredential", "REP-24", "warehouse_credential", "needs the `reporting` schema of read-only views and its row-level security, a migration step (REP-24, handoff)")),
  "GET /v1/tables/{tableKey}/export-fields": handle(notBuiltHere("getExportFields", "REP-18", null)),
  "PUT /v1/tables/{tableKey}/export-fields": handle(notBuiltHere("setExportFields", "REP-18", null)),
  "POST /v1/tables/{tableKey}/suggest": handle(notBuiltHere("suggestTableFilters", "REP-12", null)),
};
