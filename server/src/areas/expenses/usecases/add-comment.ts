import type { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { COMMENT_SELECT, requireSubject } from "../comments.js";
import type { CommentIn } from "../comments.js";
import { recordId } from "../ids.js";
import { reachableDocuments } from "../receipts.js";

/**
 * POST /v1/comments: anyone who may read the subject comments on it (at most 5 files). Each mentioned person is of the
 * caller's organisation and each file within the caller's entities, else not_found and nothing is written. The same
 * text from the same person on the same thread is one comment (two taps): the second answers the first.
 */
export async function addComment(ctx: UseCaseContext, body: z.infer<typeof CommentIn>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const entityId = await requireSubject(db.pool, session, body);
  const mentions = [...new Set(body.mentions)];
  const docs = [...new Set(body.documentIds)];
  const people = await db.pool.query(`SELECT 1 FROM person WHERE organisation_id = $1 AND id = ANY($2::text[])`, [session.organisationId, mentions]);
  if (people.rows.length !== mentions.length || !(await reachableDocuments(db.pool, session, docs))) throw notFound();
  const id = await withTransaction(db, async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('comment:' || $1 || ':' || $2))`, [body.subjectId, session.personId]);
    const same = await c.query<{ id: string }>(
      `SELECT id FROM comment WHERE organisation_id = $1 AND subject_id = $2 AND author_id = $3 AND text = $4 AND deleted_at IS NULL LIMIT 1`,
      [session.organisationId, body.subjectId, session.personId, body.text],
    );
    const known = same.rows[0]?.id;
    if (known !== undefined) return known;
    const fresh = recordId("comment");
    await c.query(
      `INSERT INTO comment (id, organisation_id, entity_id, subject_type, subject_id, author_kind, author_id, text, format, source, mentions, document_ids)
       VALUES ($1, $2, $3, $4, $5, 'person', $6, $7, $8, 'web', $9::text[], $10::text[])`,
      [fresh, session.organisationId, entityId, body.subjectType, body.subjectId, session.personId, body.text, body.format, mentions, docs],
    );
    return fresh;
  });
  return (await db.pool.query(`${COMMENT_SELECT} WHERE id = $1`, [id])).rows[0];
}
