import { V2 } from "@tramp/contracts";
import { REPORT_ROUTES } from "../areas/reports/http/report-routes.js";
import { SHARING_ROUTES } from "../areas/reports/http/sharing-routes.js";
import { registerReportsSeams } from "../areas/reports/register.js";
import type { RouteRegistrar } from "../ports/index.js";

/**
 * The version 2 routes of docs/spec/dashboards.md section 6 (route file "v2-reports" of contracts/src/v2/route-table.ts).
 * Every key is named here word for word (server/tests/contract-route-files.spec.ts reads this file's text). Thin: each
 * handler calls one use case of server/src/areas/reports/. The core's hooks check the session, the path ids' scope
 * (resolvers registered by the area) and the right, before any handler runs.
 */
const KEYS = [
  "GET /v1/dashboards",
  "POST /v1/dashboards",
  "DELETE /v1/dashboards/{dashboardId}",
  "GET /v1/dashboards/{dashboardId}",
  "PATCH /v1/dashboards/{dashboardId}",
  "POST /v1/dashboards/{dashboardId}/copy",
  "GET /v1/excel/data/{dataType}",
  "POST /v1/excel/formula",
  "GET /v1/export-targets",
  "POST /v1/export-targets",
  "DELETE /v1/export-targets/{targetId}",
  "POST /v1/export-targets/{targetId}/test",
  "GET /v1/insights",
  "POST /v1/insights/{insightId}/decision",
  "GET /v1/report-templates",
  "POST /v1/reports",
  "GET /v1/reports/ap-aging",
  "GET /v1/reports/ap-aging/zip",
  "GET /v1/reports/catalogue",
  "POST /v1/reports/drill",
  "POST /v1/reports/export",
  "POST /v1/reports/run",
  "DELETE /v1/reports/{reportId}",
  "GET /v1/reports/{reportId}",
  "PATCH /v1/reports/{reportId}",
  "POST /v1/reports/{reportId}/copy",
  "GET /v1/scheduled-exports",
  "POST /v1/scheduled-exports",
  "POST /v1/scheduled-exports/preview",
  "DELETE /v1/scheduled-exports/{exportId}",
  "GET /v1/scheduled-exports/{exportId}",
  "PATCH /v1/scheduled-exports/{exportId}",
  "POST /v1/scheduled-exports/{exportId}/run",
  "GET /v1/scheduled-exports/{exportId}/runs",
  "GET /v1/shares",
  "POST /v1/shares",
  "DELETE /v1/shares/{shareId}",
  "GET /v1/software-apps",
  "PATCH /v1/software-apps/{appId}",
  "GET /v1/tables/{tableKey}/export-fields",
  "PUT /v1/tables/{tableKey}/export-fields",
  "POST /v1/tables/{tableKey}/suggest",
  "GET /v1/views",
  "POST /v1/views",
  "DELETE /v1/views/{viewId}",
  "PATCH /v1/views/{viewId}",
  "GET /v1/warehouse",
  "POST /v1/warehouse/credentials",
  "DELETE /v1/warehouse/credentials/{credentialId}",
] as const;

export default function routes(r: RouteRegistrar): void {
  registerReportsSeams();
  const handlers = { ...REPORT_ROUTES, ...SHARING_ROUTES };
  const table = V2.v2RoutesOfFile("v2-reports").map((route) => `${route.method} ${route.path}`);
  const named = new Set<string>(KEYS);
  const missing = table.filter((k) => !named.has(k));
  if (missing.length > 0 || table.length !== KEYS.length) throw new Error(`server/src/routes/v2-reports.ts: the keys differ from contracts/src/v2/route-table.ts (${missing.join(", ") || "count"})`);
  for (const key of KEYS) {
    const handler = handlers[key];
    if (handler === undefined) throw new Error(`server/src/routes/v2-reports.ts: no handler for ${key}`);
    r.serve(key, handler);
  }
}
