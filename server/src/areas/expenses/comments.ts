import { z } from "zod";
import type { Session } from "../../ports/index.js";
import { notFound } from "../../core/index.js";
import { COMMENT_MAX_FILES } from "./constants.js";
import type { Db } from "./db.js";
import { findExpense } from "./load.js";

/** The subjects a comment of this part may sit on, each with the version 1 or 2 table that proves its scope. */
export const SUBJECTS = { expense: "expense", movement: "movement", bill: "bill", document: "document" } as const;
export const SubjectIn = z.object({ subjectType: z.enum(["expense", "movement", "bill", "document"]), subjectId: z.string().regex(/^[a-z][a-z0-9]{0,7}_[0-9a-z]{6,40}$/) }).strict();
export const CommentIn = SubjectIn.extend({
  text: z.string().min(1).max(5000),
  format: z.enum(["plain", "markdown"]).default("plain"),
  mentions: z.array(z.string().regex(/^per_[0-9a-z]{6,40}$/)).max(50).default([]),
  documentIds: z.array(z.string().regex(/^doc_[0-9a-z]{6,40}$/)).max(COMMENT_MAX_FILES, `at most ${COMMENT_MAX_FILES} files on a comment`).default([]),
}).strict();

/** not_found unless the session may read the subject (the same answer for missing and out of reach). */
export async function requireSubject(db: Db, session: Session, s: z.infer<typeof SubjectIn>): Promise<string> {
  if (s.subjectType === "expense") {
    const x = await findExpense(db, session, s.subjectId);
    if (x === null) throw notFound();
    return x.entityId;
  }
  const r = await db.query<{ entity_id: string }>(`SELECT entity_id FROM ${SUBJECTS[s.subjectType]} WHERE id = $1 AND entity_id = ANY($2::text[])`, [s.subjectId, session.entityIds]);
  const row = r.rows[0];
  if (row === undefined) throw notFound();
  return row.entity_id;
}

export const COMMENT_SELECT = `SELECT id, subject_type AS "subjectType", subject_id AS "subjectId", author_kind AS "authorKind", author_id AS "authorId",
  CASE WHEN deleted_at IS NULL THEN text ELSE NULL END AS text, format, source, mentions, document_ids AS "documentIds",
  to_char(edited_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "editedAt", to_char(deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "deletedAt" FROM comment`;
