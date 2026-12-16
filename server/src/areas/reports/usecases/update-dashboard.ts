import type { V2 } from "@tramp/contracts";
import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { parseInput, UpdateDashboardBody } from "../inputs.js";
import { updateDashboardRow } from "../stores/dashboards.js";
import { reportsOf } from "../stores/reports.js";
import { mayEdit, seeDashboard } from "../visibility.js";
import { callOf } from "./context.js";

/**
 * PATCH /v1/dashboards/{dashboardId} (updateDashboard, REP-02): rename or reorder. Only the owner; a shared or
 * built-in dashboard answers not_allowed. `version` is the one read: a stale one answers conflict. The layout may
 * only place reports that live on this dashboard.
 */
export async function updateDashboard(ctx: UseCaseContext, dashboardId: string, body: unknown): Promise<V2.Dashboard> {
  const c = callOf(ctx);
  const input = parseInput(UpdateDashboardBody, body, "body");
  const seen = await seeDashboard(c.pool, c.session, c.today, dashboardId);
  if (seen === null) throw notFound();
  if (!mayEdit(seen.seat)) throw new ApiFailure("not_allowed", "a shared or built-in dashboard is read-only");
  if (input.layout !== undefined) {
    const own = new Set((await reportsOf(c.sql, c.session.organisationId, dashboardId)).map((r) => r.id));
    const strangers = input.layout.filter((l) => !own.has(l.reportId));
    if (strangers.length > 0) {
      throw new ApiFailure("invalid", "the layout places a report of another dashboard", { fields: strangers.map((s) => ({ path: "/body/layout", problem: `${s.reportId} is not on this dashboard` })) });
    }
  }
  const updated = await updateDashboardRow(c.sql, {
    id: dashboardId,
    organisationId: c.session.organisationId,
    name: input.name ?? seen.dashboard.name,
    layout: input.layout ?? seen.dashboard.layout,
    version: input.version,
    at: c.now,
  });
  if (updated === null) throw new ApiFailure("conflict", `the dashboard changed since version ${input.version}`);
  return updated;
}
