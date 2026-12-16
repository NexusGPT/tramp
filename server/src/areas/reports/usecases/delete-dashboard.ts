import { dbOf, notFound, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { hasStore, sqlOf } from "../db.js";
import { deleteDashboardRow } from "../stores/dashboards.js";
import { deleteReportsOf } from "../stores/reports.js";
import { mayEdit, seeDashboard } from "../visibility.js";
import { callOf } from "./context.js";

/**
 * DELETE /v1/dashboards/{dashboardId} (deleteDashboard, REP-02): the dashboard and its reports go in ONE
 * transaction, and the answer counts the reports removed. Reports of other dashboards are untouched (section 9:
 * deleting "Monthly close" leaves "Board pack" its reports). Live shares of the dashboard and of its reports end too.
 */
export async function deleteDashboard(ctx: UseCaseContext, dashboardId: string): Promise<{ id: string; reportsDeleted: number }> {
  const c = callOf(ctx);
  const seen = await seeDashboard(c.pool, c.session, c.today, dashboardId);
  if (seen === null) throw notFound();
  if (!mayEdit(seen.seat)) throw new ApiFailure("not_allowed", "a shared or built-in dashboard cannot be deleted");
  const shares = await hasStore(c.pool, "share");
  const reportsDeleted = await withTransaction(dbOf(ctx), async (client) => {
    const sql = sqlOf(client);
    if (shares) {
      await sql(
        `UPDATE share SET removed_at = $3::timestamptz WHERE organisation_id = $1 AND removed_at IS NULL
           AND ((subject_type = 'dashboard' AND subject_id = $2)
             OR (subject_type = 'report' AND subject_id IN (SELECT id FROM report WHERE organisation_id = $1 AND dashboard_id = $2)))`,
        [c.session.organisationId, dashboardId, c.now],
      );
    }
    const n = await deleteReportsOf(sql, c.session.organisationId, dashboardId);
    await deleteDashboardRow(sql, c.session.organisationId, dashboardId);
    return n;
  });
  return { id: dashboardId, reportsDeleted };
}
