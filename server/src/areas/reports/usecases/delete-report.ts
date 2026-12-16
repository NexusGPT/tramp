import { dbOf, notFound, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { hasStore, sqlOf } from "../db.js";
import { unplaceReport } from "../stores/dashboards.js";
import { deleteReportRow } from "../stores/reports.js";
import { mayEdit, seeReport } from "../visibility.js";
import { callOf } from "./context.js";

/** DELETE /v1/reports/{reportId} (deleteReport): the owner removes it from its dashboard and its layout. */
export async function deleteReport(ctx: UseCaseContext, reportId: string): Promise<{ id: string }> {
  const c = callOf(ctx);
  const seen = await seeReport(c.pool, c.session, c.today, reportId);
  if (seen === null) throw notFound();
  if (!mayEdit(seen.seat)) throw new ApiFailure("not_allowed", "a shared or built-in report cannot be deleted");
  const shares = await hasStore(c.pool, "share");
  await withTransaction(dbOf(ctx), async (client) => {
    const sql = sqlOf(client);
    if (shares) await sql(`UPDATE share SET removed_at = $3::timestamptz WHERE organisation_id = $1 AND subject_type = 'report' AND subject_id = $2 AND removed_at IS NULL`, [c.session.organisationId, reportId, c.now]);
    await deleteReportRow(sql, c.session.organisationId, reportId);
    await unplaceReport(sql, c.session.organisationId, seen.report.dashboardId, reportId, c.now);
  });
  return { id: reportId };
}
