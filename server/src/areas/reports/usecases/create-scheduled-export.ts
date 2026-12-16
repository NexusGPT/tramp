import { dbOf, loadSession, notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newV2Id, requireStore } from "../db.js";
import { CreateExportBody } from "../export-inputs.js";
import { parseInput } from "../inputs.js";
import { hasWholeOrganisation } from "../policy.js";
import { nextDue } from "../schedule.js";
import { insertExport } from "../stores/scheduled-exports.js";
import type { ScheduledExport } from "../stores/scheduled-exports.js";
import { seeReport } from "../visibility.js";
import { callOf } from "./context.js";

/**
 * POST /v1/scheduled-exports (createScheduledExport, REP-19 and REP-21). Needs `schedule_export` (the core) AND a
 * whole-organisation scope (section 7). The data follows the creator's scope (run_as_person_id). Emailed exports go
 * only to people of the organisation who cover the export's entities: an address that is not a person is `invalid`
 * and nothing is written (section 9). A cron schedule is not built by this part: 501 naming it.
 */
export async function createScheduledExport(ctx: UseCaseContext, body: unknown): Promise<ScheduledExport> {
  const c = callOf(ctx);
  const input = parseInput(CreateExportBody, body, "body");
  if (!hasWholeOrganisation(c.session.access.scope)) throw new ApiFailure("not_allowed", "scheduled exports need access to the whole organisation (section 7)");
  await requireStore(c.pool, "scheduled_export");
  if (input.schedule.kind === "cron") throw new ApiFailure("not_built", "cron schedules are not built yet (svc-reports handoff); pick daily, weekdays, weekly, monthly or every N hours");
  if (input.source.kind === "report" && (await seeReport(c.pool, c.session, c.today, input.source.reportId)) === null) throw notFound();
  if (input.entityId !== null && !c.session.entityIds.includes(input.entityId)) throw notFound();
  const scope = input.entityId === null ? c.session.entityIds : [input.entityId];
  if (input.destination.kind === "people") {
    const wrong: string[] = [];
    for (const personId of new Set(input.destination.recipientPersonIds)) {
      const p = await c.sql<{ id: string }>(`SELECT id FROM person WHERE id = $1 AND organisation_id = $2 AND status = 'active'`, [personId, c.session.organisationId]);
      const s = p.length === 0 ? null : await loadSession(dbOf(ctx), personId);
      if (s === null || !scope.every((e) => s.session.entityIds.includes(e))) wrong.push(personId);
    }
    if (wrong.length > 0) {
      throw new ApiFailure("invalid", "a recipient is not a person of the organisation who reads every entity of this export", { fields: wrong.map((w) => ({ path: "/body/destination/recipientPersonIds", problem: `${w} cannot receive it` })) });
    }
  } else {
    await requireStore(c.pool, "export_target");
    const t = await c.sql<{ kind: string }>(`SELECT kind FROM export_target WHERE id = $1 AND organisation_id = $2`, [input.destination.exportTargetId, c.session.organisationId]);
    if (t[0] === undefined) throw notFound();
    if (t[0].kind !== input.destination.kind) throw new ApiFailure("invalid", "the export target is of another kind", { fields: [{ path: "/body/destination/exportTargetId", problem: `a ${t[0].kind} target` }] });
  }
  const e: ScheduledExport = {
    id: newV2Id("sxp"),
    organisationId: c.session.organisationId,
    entityId: input.entityId,
    name: input.name,
    sourceKind: input.source.kind,
    reportId: input.source.kind === "report" ? input.source.reportId : null,
    dataset: input.source.kind === "dataset" ? input.source.dataset : null,
    content: input.content,
    format: "csv",
    columns: [],
    steps: [],
    destinationKind: input.destination.kind,
    recipientPersonIds: input.destination.kind === "people" ? [...new Set(input.destination.recipientPersonIds)] : [],
    exportTargetId: input.destination.kind === "people" ? null : input.destination.exportTargetId,
    folder: input.destination.kind === "people" ? null : input.destination.folder,
    message: input.message,
    schedule: input.schedule,
    notifyOn: input.notifyOn,
    runAsPersonId: c.session.personId,
    state: "on",
    nextRunAt: nextDue(input.schedule, c.now),
    lastRunAt: null,
    createdBy: c.session.personId,
    createdAt: c.now,
    updatedAt: c.now,
  };
  await insertExport(c.pool, c.pool, e);
  return e;
}
