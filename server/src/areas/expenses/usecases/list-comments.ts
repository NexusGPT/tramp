import type { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { COMMENT_SELECT, SubjectIn, requireSubject } from "../comments.js";

export const ListCommentsQuery = SubjectIn;

/** GET /v1/comments: the thread of one subject the caller may read, oldest first; a deleted comment shows no text. */
export async function listComments(ctx: UseCaseContext, q: z.infer<typeof SubjectIn>): Promise<{ items: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  await requireSubject(db, session, q);
  const r = await db.query(`${COMMENT_SELECT} WHERE organisation_id = $1 AND subject_type = $2 AND subject_id = $3 ORDER BY id`, [session.organisationId, q.subjectType, q.subjectId]);
  return { items: r.rows };
}
