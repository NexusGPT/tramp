import type { V2 } from "@tramp/contracts";
import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { checkDefinition, parseDefinition } from "../definition.js";
import { parseInput, UpdateReportBody } from "../inputs.js";
import { updateReportRow } from "../stores/reports.js";
import { mayEdit, seeReport } from "../visibility.js";
import { callOf } from "./context.js";

/** PATCH /v1/reports/{reportId} (updateReport): the owner changes title or definition; stale version → conflict. */
export async function updateReport(ctx: UseCaseContext, reportId: string, body: unknown): Promise<V2.Report> {
  const c = callOf(ctx);
  const input = parseInput(UpdateReportBody, body, "body");
  const seen = await seeReport(c.pool, c.session, c.today, reportId);
  if (seen === null) throw notFound();
  if (!mayEdit(seen.seat)) throw new ApiFailure("not_allowed", "a shared or built-in report is read-only");
  const definition = input.definition === undefined ? seen.report.definition : parseDefinition(input.definition);
  if (input.definition !== undefined) checkDefinition(parseDefinition(input.definition));
  const updated = await updateReportRow(c.sql, { id: reportId, organisationId: c.session.organisationId, title: input.title ?? seen.report.title, definition, version: input.version, at: c.now });
  if (updated === null) throw new ApiFailure("conflict", `the report changed since version ${input.version}`);
  return updated;
}
