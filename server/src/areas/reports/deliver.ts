import type pg from "pg";
import { loadSession } from "../../core/access.js";
import type { CoreDatabase } from "../../core/index.js";
import { areaPort } from "../../ports/index.js";
import type { Ports } from "../../ports/index.js";
import { sqlOf } from "./db.js";
import { exportBytes, exportRows } from "./export-file.js";
import type { ExportDataset } from "./export-file.js";
import { finishRun } from "./stores/export-runs.js";
import type { ExportRun } from "./stores/export-runs.js";
import type { ScheduledExport } from "./stores/scheduled-exports.js";
import { findReport } from "./stores/reports.js";

/**
 * Delivers one claimed run (REP-16, REP-19, REP-22): builds the file with the scope of the export's run-as person
 * (section 5 run_as_person_id), stores it beside the database, then hands it to its destination. Every failure ends
 * the run as `failed` with its reason in the run history; nothing is thrown past the run (a job never swallows an
 * error silently: the reason is the run's state). People get ONE notice each with the file's signed link through the
 * notices port (notifications.md rule 9: never an attachment); an SFTP folder or a bucket goes through the export
 * uploader, which this build does not have yet (handoff: an SSH client dependency).
 */
export async function deliverRun(deps: { db: CoreDatabase; ports: Ports }, e: ScheduledExport, run: ExportRun, now: string, today: string): Promise<ExportRun> {
  const pool: pg.Pool = deps.db.pool;
  const fail = (reason: string, extra: { rowCount: number | null; fileName: string | null; fileKey: string | null } = { rowCount: null, fileName: null, fileKey: null }) =>
    finishRun(pool, run.id, { state: "failed", at: now, failureReason: reason, ...extra });
  try {
    const who = await loadSession(deps.db, e.runAsPersonId);
    if (who === null || who.status !== "active") return await fail("the person whose scope this export follows is no longer active");
    const entityIds = e.entityId === null ? who.session.entityIds : who.session.entityIds.filter((id) => id === e.entityId);
    let definition: unknown | null = null;
    if (e.sourceKind === "report") {
      const report = e.reportId === null ? null : await findReport(sqlOf(pool), e.organisationId, e.reportId);
      if (report === null) return await fail("the report of this export was deleted");
      definition = report.definition;
    }
    const file = await exportRows(sqlOf(pool), { definition, dataset: e.sourceKind === "dataset" ? (e.dataset as ExportDataset) : null, content: e.content, asOf: today }, entityIds);
    const fileName = `${e.name.replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "export"}-${today}.csv`;
    const fileKey = `exports/reports/${e.organisationId}/${run.id}/${fileName}`;
    await deps.ports.files.put({ key: fileKey, bytes: exportBytes(file), contentType: "text/csv" });
    const done = { rowCount: file.rows.length, fileName, fileKey };
    if (e.destinationKind !== "people") return await fail(`no ${e.destinationKind === "sftp" ? "SFTP" : "bucket"} uploader in this build (an SSH or S3 client is a core seam, handoff)`, done);
    let notices;
    try {
      notices = areaPort("notices");
    } catch {
      return await fail("the notices port is not built yet (svc-notices); the file is stored", done);
    }
    for (const personId of e.recipientPersonIds) {
      await notices.send({
        organisationId: e.organisationId,
        entityId: e.entityId,
        recipientPersonId: personId,
        kind: "export_ready",
        subjectType: "export_run",
        subjectId: run.id,
        facts: { exportName: e.name, fileName, fileKey, rowCount: file.rows.length, completedAt: now, message: e.message },
        dedupeKey: `export_run:${run.id}:${personId}`,
      });
    }
    return await finishRun(pool, run.id, { state: "delivered", at: now, failureReason: null, ...done });
  } catch (err) {
    return await fail(err instanceof Error ? err.message : String(err));
  }
}
