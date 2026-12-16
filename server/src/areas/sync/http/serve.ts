import type { FastifyRequest } from "fastify";
import { ctxOf } from "../../../core/index.js";
import type { RouteRegistrar } from "../../../ports/index.js";
import { downloadAccountingBackup } from "../usecases/backup.js";
import { disconnectConnection, listAccountingConnections, pickAccountingCompany, refreshAccountingFields } from "../usecases/connections.js";
import { exportItems, listExports, resetExport } from "../usecases/exports.js";
import { mapOldValues } from "../usecases/field-maps.js";
import { listExportLayouts, setExportLayout, uploadChartFile } from "../usecases/file-setup.js";
import { createFieldOptionFilterRules, deleteFieldOptionFilterRules, listFieldOptionFilterRules } from "../usecases/filter-rules.js";
import { markSynced, markUnsynced } from "../usecases/item-actions.js";
import { listSyncItems } from "../usecases/items.js";
import { getSyncRun, retrySyncItem, startSyncRun } from "../usecases/runs.js";
import { getSyncSettings, updateSyncSettings } from "../usecases/settings.js";
import { listSftpJobs, setSftpJob } from "../usecases/sftp.js";
import { listReadyItems, markReadyToMigrate, registerInterfaceConnection, updateInterfaceConnection } from "../usecases/interface-connections.js";
import { reportSyncResults, reportUnsyncs } from "../usecases/interface-results.js";
import { changeAccountingListItem, listAccountingList, uploadAccountingList } from "../usecases/lists.js";
import { devTokenRoute, param, withStatus } from "./gate.js";

/** The session routes of docs/spec/accounting-sync.md section 6 (core has checked session, path scope and right). */
export function serveSession(r: RouteRegistrar): void {
  r.serve("GET /v1/accounting/connections", async (q) => listAccountingConnections(ctxOf(q), q.query));
  r.serve("POST /v1/accounting/connections/{connectionId}/companies", async (q) => pickAccountingCompany(ctxOf(q), param(q, "connectionId"), q.body));
  r.serve("POST /v1/accounting/connections/{connectionId}/refresh", async (q) => refreshAccountingFields(ctxOf(q), param(q, "connectionId")));
  r.serve("DELETE /v1/connections/{connectionId}", async (q) => disconnectConnection(ctxOf(q), param(q, "connectionId"), q.body));
  r.serve("GET /v1/entities/{entityId}/sync-settings", async (q) => getSyncSettings(ctxOf(q), param(q, "entityId")));
  r.serve("PUT /v1/entities/{entityId}/sync-settings", async (q) => updateSyncSettings(ctxOf(q), param(q, "entityId"), q.body));
  r.serve("GET /v1/accounting/sync-items", async (q) => listSyncItems(ctxOf(q), q.query));
  r.serve("POST /v1/accounting/sync-runs", withStatus(201, async (q) => startSyncRun(ctxOf(q), q.body)));
  r.serve("GET /v1/accounting/sync-runs/{runId}", async (q) => getSyncRun(ctxOf(q), param(q, "runId")));
  r.serve("POST /v1/accounting/sync-items/{itemId}/retry", async (q) => retrySyncItem(ctxOf(q), param(q, "itemId")));
  r.serve("POST /v1/accounting/sync-items/mark-synced", async (q) => markSynced(ctxOf(q), q.body));
  r.serve("POST /v1/accounting/sync-items/{itemId}/unsync", async (q) => markUnsynced(ctxOf(q), param(q, "itemId")));
  r.serve("POST /v1/accounting/chart-file", withStatus(201, async (q) => uploadChartFile(ctxOf(q), q.body)));
  r.serve("POST /v1/accounting/exports", async (q) => exportItems(ctxOf(q), q.body));
  r.serve("GET /v1/accounting/exports", async (q) => listExports(ctxOf(q), q.query));
  r.serve("POST /v1/accounting/exports/{exportId}/reset", async (q) => resetExport(ctxOf(q), param(q, "exportId")));
  r.serve("GET /v1/accounting/export-layouts", async (q) => listExportLayouts(ctxOf(q), q.query));
  r.serve("PUT /v1/accounting/export-layouts/{layoutId}", async (q) => setExportLayout(ctxOf(q), param(q, "layoutId"), q.body));
  r.serve("GET /v1/accounting/sftp-jobs", async (q) => listSftpJobs(ctxOf(q), q.query));
  r.serve("PUT /v1/accounting/sftp-jobs/{jobId}", async (q) => setSftpJob(ctxOf(q), param(q, "jobId"), q.body));
  r.serve("GET /v1/accounting/backup", async (q) => downloadAccountingBackup(ctxOf(q), q.query));
  r.serve("PUT /v1/accounting/field-maps", async (q) => mapOldValues(ctxOf(q), q.body));
  r.serve("GET /v1/accounting/field-option-filter-rules", async (q) => listFieldOptionFilterRules(ctxOf(q)));
  r.serve("POST /v1/accounting/field-option-filter-rules", withStatus(201, async (q) => createFieldOptionFilterRules(ctxOf(q), q.body)));
  r.serve("DELETE /v1/accounting/field-option-filter-rules", async (q) => deleteFieldOptionFilterRules(ctxOf(q), q.body));
}

/** The accounting interface for programs (developer tokens, SYNC-28 to SYNC-32). */
export function serveInterface(r: RouteRegistrar): void {
  const list = (q: FastifyRequest) => param(q, "list");
  r.serve("POST /v1/accounting/interface-connections", devTokenRoute(withStatus(201, async (q) => registerInterfaceConnection(ctxOf(q), q.body))));
  r.serve("PATCH /v1/accounting/interface-connections/{connectionId}", devTokenRoute(async (q) => updateInterfaceConnection(ctxOf(q), param(q, "connectionId"), q.body)));
  r.serve("POST /v1/accounting/interface-connections/{connectionId}/ready-to-migrate", devTokenRoute(async (q) => markReadyToMigrate(ctxOf(q), param(q, "connectionId"))));
  r.serve("GET /v1/accounting/lists/{list}", devTokenRoute(async (q) => listAccountingList(ctxOf(q), list(q), q.query)));
  r.serve("POST /v1/accounting/lists/{list}", devTokenRoute(withStatus(201, async (q) => uploadAccountingList(ctxOf(q), list(q), q.body))));
  r.serve("PATCH /v1/accounting/lists/{list}/{remoteId}", devTokenRoute(async (q) => changeAccountingListItem(ctxOf(q), list(q), param(q, "remoteId"), q.body, false)));
  r.serve("DELETE /v1/accounting/lists/{list}/{remoteId}", devTokenRoute(async (q) => changeAccountingListItem(ctxOf(q), list(q), param(q, "remoteId"), q.body, true)));
  r.serve("GET /v1/accounting/ready-items", devTokenRoute(async (q) => listReadyItems(ctxOf(q), q.query)));
  r.serve("POST /v1/accounting/sync-results", devTokenRoute(async (q) => reportSyncResults(ctxOf(q), q.body)));
  r.serve("POST /v1/accounting/unsync-reports", devTokenRoute(async (q) => reportUnsyncs(ctxOf(q), q.body)));
}
