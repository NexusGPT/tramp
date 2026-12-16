import type { UseCaseContext } from "../../../ports/index.js";
import { checkDefinition, parseDefinition } from "../definition.js";
import { runDefinition } from "../engine/run.js";
import type { ReportResult } from "../engine/run.js";
import { parseInput, RunBody } from "../inputs.js";
import { callOf } from "./context.js";
import { scopeFor } from "./scope-for.js";

/**
 * POST /v1/reports/run (runReport, REP-01 and REP-08): runs a definition (saved or not: the current settings, unsaved
 * changes included) through the one report engine, limited to the caller's scope. A key outside the catalogue
 * answers `invalid` naming the field. `reportId` names the saved report the screen shows, for a shared one's scope.
 */
export async function runReport(ctx: UseCaseContext, body: unknown): Promise<ReportResult & { note: string | null }> {
  const c = callOf(ctx);
  const input = parseInput(RunBody, body, "body");
  const def = parseDefinition(input.definition);
  const ds = checkDefinition(def);
  const scope = await scopeFor(ctx, input.reportId);
  const result = await runDefinition(c.sql, def, ds, scope.entityIds, input.period);
  return { ...result, note: scope.note };
}
