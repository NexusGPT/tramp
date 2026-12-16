import { dbOf, notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { deliverRun } from "../deliver.js";
import { exportRows } from "../export-file.js";
import { PreviewExportBody } from "../export-inputs.js";
import { parseInput } from "../inputs.js";
import { claimRun, processingRun } from "../stores/export-runs.js";
import type { ExportRun } from "../stores/export-runs.js";
import { findExport } from "../stores/scheduled-exports.js";
import { seeReport } from "../visibility.js";
import { callOf } from "./context.js";

/**
 * POST /v1/scheduled-exports/{exportId}/run (runExportNow, REP-21 "Run now"): one run outside the schedule, now.
 * While a run of this export is processing it answers conflict. The run's due time is now, so it never collides
 * with a scheduled due time.
 */
export async function runExportNow(ctx: UseCaseContext, exportId: string): Promise<ExportRun> {
  const c = callOf(ctx);
  const e = await findExport(c.pool, c.session.organisationId, exportId);
  if (e === null) throw notFound();
  if (await processingRun(c.pool, exportId)) throw new ApiFailure("conflict", "a run of this export is processing");
  const run = await claimRun(c.pool, { organisationId: e.organisationId, scheduledExportId: e.id, trigger: "run_now", dueAt: c.now, at: c.now });
  if (run === null) throw new ApiFailure("conflict", "a run of this export started at this very moment");
  return deliverRun({ db: dbOf(ctx), ports: ctx.ports }, e, run, c.now, c.today);
}

/**
 * POST /v1/scheduled-exports/preview (previewExport, REP-20): the first rows of an export as the caller would get
 * them, without storing anything. File-shaping steps are not built by this part (handoff): the preview shows the
 * rows before any step.
 */
export async function previewExport(ctx: UseCaseContext, body: unknown): Promise<{ header: string[]; rows: Array<Array<string | number>>; rowCount: number }> {
  const c = callOf(ctx);
  const input = parseInput(PreviewExportBody, body, "body");
  let definition: unknown | null = null;
  if (input.source.kind === "report") {
    const seen = await seeReport(c.pool, c.session, c.today, input.source.reportId);
    if (seen === null) throw notFound();
    definition = seen.report.definition;
  }
  if (input.entityId !== null && !c.session.entityIds.includes(input.entityId)) throw notFound();
  const scope = input.entityId === null ? c.session.entityIds : [input.entityId];
  const file = await exportRows(c.sql, { definition, dataset: input.source.kind === "dataset" ? input.source.dataset : null, content: input.content, asOf: c.today }, scope);
  return { header: file.header, rows: file.rows.slice(0, 20), rowCount: file.rows.length };
}
