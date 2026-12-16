import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { findShare, markShareRemoved } from "../stores/shares.js";
import { callOf } from "./context.js";

/**
 * DELETE /v1/shares/{shareId} (removeShare, REP-15): the sharer ends a share, or the recipient removes it from their
 * list; it is hidden at once (the subject answers not_found to the recipient from the next call). The sharer's own
 * report or dashboard stays. Anyone else gets not_found.
 */
export async function removeShare(ctx: UseCaseContext, shareId: string): Promise<{ id: string; removedAt: string }> {
  const c = callOf(ctx);
  const share = await findShare(c.pool, c.session.organisationId, shareId);
  if (share === null || share.removedAt !== null) throw notFound();
  if (share.sharedBy !== c.session.personId && share.recipientPersonId !== c.session.personId) throw notFound();
  await markShareRemoved(c.pool, shareId, c.now);
  return { id: shareId, removedAt: c.now };
}
