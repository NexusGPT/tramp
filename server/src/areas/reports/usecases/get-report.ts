import type { V2 } from "@tramp/contracts";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { mayEdit, seeReport } from "../visibility.js";
import { callOf } from "./context.js";

/** GET /v1/reports/{reportId} (getReport): a report the caller may open, with its read-only flag. */
export async function getReport(ctx: UseCaseContext, reportId: string): Promise<V2.Report & { readOnly: boolean }> {
  const c = callOf(ctx);
  const seen = await seeReport(c.pool, c.session, c.today, reportId);
  if (seen === null) throw notFound();
  return { ...seen.report, readOnly: !mayEdit(seen.seat) };
}
