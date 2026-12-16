import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { RunsQuery, UpdateExportBody } from "../export-inputs.js";
import { parseInput } from "../inputs.js";
import { nextDue } from "../schedule.js";
import { runsOf } from "../stores/export-runs.js";
import type { ExportRun } from "../stores/export-runs.js";
import { deleteExport, findExport, listExports, saveExport } from "../stores/scheduled-exports.js";
import type { ScheduledExport } from "../stores/scheduled-exports.js";
import { callOf } from "./context.js";

/** GET /v1/scheduled-exports (listScheduledExports): the organisation's exports with their last and next run. */
export async function listScheduledExports(ctx: UseCaseContext): Promise<{ exports: ScheduledExport[] }> {
  const c = callOf(ctx);
  return { exports: await listExports(c.pool, c.session.organisationId) };
}

/** GET /v1/scheduled-exports/{exportId} (getScheduledExport). */
export async function getScheduledExport(ctx: UseCaseContext, exportId: string): Promise<ScheduledExport> {
  const c = callOf(ctx);
  const e = await findExport(c.pool, c.session.organisationId, exportId);
  if (e === null) throw notFound();
  return e;
}

/**
 * PATCH /v1/scheduled-exports/{exportId} (updateScheduledExport): rename, reschedule, turn off (state off) or on.
 * `updatedAt` is the one read: a changed export answers conflict. A new schedule recomputes the next run.
 */
export async function updateScheduledExport(ctx: UseCaseContext, exportId: string, body: unknown): Promise<ScheduledExport> {
  const c = callOf(ctx);
  const input = parseInput(UpdateExportBody, body, "body");
  const e = await findExport(c.pool, c.session.organisationId, exportId);
  if (e === null) throw notFound();
  if (Date.parse(e.updatedAt) !== Date.parse(input.updatedAt)) throw new ApiFailure("conflict", "the export changed since it was read");
  if (input.schedule?.kind === "cron") throw new ApiFailure("not_built", "cron schedules are not built yet (svc-reports handoff)");
  const schedule = input.schedule ?? e.schedule;
  const state = input.state ?? e.state;
  const next: ScheduledExport = {
    ...e,
    name: input.name ?? e.name,
    schedule,
    message: input.message === undefined ? e.message : input.message,
    notifyOn: input.notifyOn ?? e.notifyOn,
    state,
    nextRunAt: state === "off" ? null : input.schedule !== undefined || e.state === "off" ? nextDue(schedule, c.now) : e.nextRunAt,
    updatedAt: c.now,
  };
  await saveExport(c.pool, next);
  return next;
}

/** DELETE /v1/scheduled-exports/{exportId} (deleteScheduledExport): its runs stay as history. */
export async function deleteScheduledExport(ctx: UseCaseContext, exportId: string): Promise<{ id: string }> {
  const c = callOf(ctx);
  const e = await findExport(c.pool, c.session.organisationId, exportId);
  if (e === null) throw notFound();
  await deleteExport(c.pool, c.session.organisationId, exportId);
  return { id: exportId };
}

/** GET /v1/scheduled-exports/{exportId}/runs (listExportRuns, REP-22): processing, delivered, failed, outcome unavailable. */
export async function listExportRuns(ctx: UseCaseContext, exportId: string, query: unknown): Promise<{ runs: ExportRun[] }> {
  const c = callOf(ctx);
  const page = parseInput(RunsQuery, query, "query");
  if ((await findExport(c.pool, c.session.organisationId, exportId)) === null) throw notFound();
  return { runs: await runsOf(c.pool, c.session.organisationId, exportId, page) };
}
