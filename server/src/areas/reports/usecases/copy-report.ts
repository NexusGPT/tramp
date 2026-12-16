import type { V2 } from "@tramp/contracts";
import { dbOf, notFound, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newV2Id, sqlOf } from "../db.js";
import { checkDefinition, parseDefinition } from "../definition.js";
import { CopyBody, parseInput } from "../inputs.js";
import { placeReport } from "../stores/dashboards.js";
import { insertReport } from "../stores/reports.js";
import { mayEdit, seeDashboard, seeReport } from "../visibility.js";
import { callOf } from "./context.js";

/** POST /v1/reports/{reportId}/copy (copyReport, REP-03): an independent copy on one of the caller's dashboards. */
export async function copyReport(ctx: UseCaseContext, reportId: string, body: unknown): Promise<V2.Report> {
  const c = callOf(ctx);
  const input = parseInput(CopyBody, body, "body");
  const seen = await seeReport(c.pool, c.session, c.today, reportId);
  if (seen === null) throw notFound();
  const target = input.dashboardId ?? seen.report.dashboardId;
  const onTarget = await seeDashboard(c.pool, c.session, c.today, target);
  if (onTarget === null) throw notFound();
  if (!mayEdit(onTarget.seat)) throw new ApiFailure("not_allowed", "a copy goes on a dashboard of your own");
  checkDefinition(parseDefinition(seen.report.definition));
  const copy: V2.Report = { ...seen.report, id: newV2Id("rpt"), dashboardId: target, title: input.title ?? seen.report.title, origin: "copy", createdBy: c.session.personId, createdAt: c.now, updatedAt: c.now, version: 0 };
  await withTransaction(dbOf(ctx), async (client) => {
    const sql = sqlOf(client);
    await insertReport(sql, copy);
    await placeReport(sql, c.session.organisationId, target, copy.id, c.now);
  });
  return copy;
}
