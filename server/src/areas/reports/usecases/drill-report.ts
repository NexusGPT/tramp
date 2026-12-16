import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { checkDefinition, parseDefinition } from "../definition.js";
import { drillDefinition } from "../engine/drill.js";
import type { DrillResult } from "../engine/drill.js";
import { DrillBody, parseInput } from "../inputs.js";
import { callOf } from "./context.js";
import { scopeFor } from "./scope-for.js";

/**
 * POST /v1/reports/drill (drillReport, REP-06): the records behind one clicked group. Each row carries its record id,
 * so it opens its own screen; a row the reader may not open answers not_found there (section 7 "Sharing").
 * The clicked values must name groupings of the report: anything else is `invalid`.
 */
export async function drillReport(ctx: UseCaseContext, body: unknown): Promise<DrillResult & { note: string | null }> {
  const c = callOf(ctx);
  const input = parseInput(DrillBody, body, "body");
  const def = parseDefinition(input.definition);
  const ds = checkDefinition(def);
  const strangers = Object.keys(input.groups).filter((k) => !def.groupBy.includes(k));
  if (strangers.length > 0) {
    throw new ApiFailure("invalid", "a clicked value names a grouping the report does not have", { fields: strangers.map((k) => ({ path: `/body/groups/${k}`, problem: "not a grouping of this report" })) });
  }
  if (input.periodStart !== null && def.timeGrain === null) {
    throw new ApiFailure("invalid", "a clicked period needs a report with a time grain", { fields: [{ path: "/body/periodStart", problem: "the report has no time grain" }] });
  }
  const scope = await scopeFor(ctx, input.reportId);
  const result = await drillDefinition(c.sql, { def, ds, entityIds: scope.entityIds, period: input.period, groups: input.groups, periodStart: input.periodStart });
  return { ...result, note: scope.note };
}
