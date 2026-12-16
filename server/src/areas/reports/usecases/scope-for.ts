import { dbOf, loadSession, notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { seeReport } from "../visibility.js";
import { callOf } from "./context.js";

export interface RunScope {
  entityIds: string[];
  /** Section 7 "Sharing": the words a screen shows when the sharer's view holds nothing any more. */
  note: string | null;
}

/**
 * Whose scope a run reads (section 7 "Who sees what" and "Sharing"). Always the caller's own entityIds, except a
 * run of a report shared with the caller in "What I can see" (sender_view): then the SHARER's scope, computed at
 * each open; a sharer who left or lost the entities makes the run empty and says "The sharer no longer has access".
 * A report id the caller may not open is not_found.
 */
export async function scopeFor(ctx: UseCaseContext, reportId: string | undefined): Promise<RunScope> {
  const c = callOf(ctx);
  const own: RunScope = { entityIds: [...c.session.entityIds], note: null };
  if (reportId === undefined) return own;
  const seen = await seeReport(c.pool, c.session, c.today, reportId);
  if (seen === null) throw notFound();
  if (seen.seat.kind !== "shared" || seen.seat.share.accessMode !== "sender_view") return own;
  const sharer = await loadSession(dbOf(ctx), seen.seat.share.sharedBy);
  if (sharer === null || sharer.status !== "active" || sharer.session.entityIds.length === 0) {
    return { entityIds: [], note: "The sharer no longer has access" };
  }
  return { entityIds: sharer.session.entityIds, note: null };
}
