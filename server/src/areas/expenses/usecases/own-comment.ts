import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { COMMENT_SELECT } from "../comments.js";

/** The one change path of a comment: only its author, never a deleted one. */
export async function ownComment(ctx: UseCaseContext, commentId: string, set: string, args: unknown[]): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const r = await db.query<{ authorId: string | null }>(`SELECT author_id AS "authorId" FROM comment WHERE id = $1 AND organisation_id = $2 AND deleted_at IS NULL`, [commentId, session.organisationId]);
  const row = r.rows[0];
  if (row === undefined) throw notFound();
  if (row.authorId !== session.personId) throw new ApiFailure("not_allowed", "only its author changes a comment");
  await db.query(`UPDATE comment SET ${set} WHERE id = $1`, [commentId, ...args]);
  return (await db.query(`${COMMENT_SELECT} WHERE id = $1`, [commentId])).rows[0];
}
