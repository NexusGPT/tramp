import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { requireStore } from "../db.js";
import { ListSharesQuery, parseInput } from "../inputs.js";
import { sharesOfSubject } from "../stores/shares.js";
import type { Share } from "../stores/shares.js";
import { mayEdit, seeDashboard, seeReport } from "../visibility.js";
import { callOf } from "./context.js";

/**
 * GET /v1/shares (listShares, REP-15): the live shares of a subject. The owner sees every recipient; a recipient
 * sees only their own share. A subject the caller may not open is not_found.
 */
export async function listShares(ctx: UseCaseContext, query: unknown): Promise<{ shares: Share[] }> {
  const c = callOf(ctx);
  const input = parseInput(ListSharesQuery, query, "query");
  await requireStore(c.pool, "share");
  const seen = input.subjectType === "dashboard"
    ? await seeDashboard(c.pool, c.session, c.today, input.subjectId)
    : await seeReport(c.pool, c.session, c.today, input.subjectId);
  if (seen === null) throw notFound();
  const all = await sharesOfSubject(c.pool, c.session.organisationId, input.subjectType, input.subjectId);
  return { shares: mayEdit(seen.seat) ? all : all.filter((s) => s.recipientPersonId === c.session.personId) };
}
