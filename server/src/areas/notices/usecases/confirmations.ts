import { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import { ApiFailure, type UseCaseContext } from "../../../ports/index.js";
import { approvalDecide } from "../../../ports/v2/index.js";
import { parsed } from "./list-notices.js";

const AnswerBody = z.object({ decision: z.enum(["confirm", "refuse"]) }).strict();
const SubjectQuery = z.object({ subjectType: z.string().regex(/^[a-z_]{2,30}$/), subjectId: z.string().regex(/^[a-z][a-z0-9]{0,7}_[0-9a-z]{6,40}$/) }).strict();

/**
 * POST /v1/confirmations/{confirmationId} (answerConfirmation, NOTE-38): an outside AI tool's request waits for the
 * person's own tap. Confirm runs the asked action through the one approval engine as that person; refuse closes it.
 * Only the person it waits on may answer; an expired or answered request answers `conflict`.
 */
export async function answerConfirmation(ctx: UseCaseContext, params: { confirmationId: string }, body: unknown) {
  const b = parsed(AnswerBody, body, "body");
  const s = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const row = (
    await db.query<{ id: string; action: "approve" | "reject" | null; subject_type: string | null; subject_id: string | null; state: string; expires_at: Date | null }>(
      `SELECT id, action, subject_type, subject_id, state, expires_at FROM pending_confirmation WHERE id = $1 AND organisation_id = $2 AND person_id = $3`,
      [params.confirmationId, s.organisationId, s.personId],
    )
  ).rows[0];
  if (!row) throw notFound();
  const now = ctx.ports.clock.now();
  if (row.state !== "waiting" || (row.expires_at !== null && row.expires_at.getTime() <= Date.parse(now))) throw new ApiFailure("conflict", "This request expired.");
  if (b.decision === "refuse") {
    await db.query(`UPDATE pending_confirmation SET state = 'refused' WHERE id = $1 AND state = 'waiting'`, [row.id]);
    return { id: row.id, state: "refused" };
  }
  if (row.action === null || row.subject_type === null || row.subject_id === null) throw new ApiFailure("conflict", "this request names no action");
  const result = await approvalDecide()({ session: s, subjectType: row.subject_type, subjectId: row.subject_id, verdict: row.action });
  await db.query(`UPDATE pending_confirmation SET state = 'confirmed' WHERE id = $1 AND state = 'waiting'`, [row.id]);
  return { id: row.id, state: "confirmed", engine: result };
}

/** GET /v1/outside-messages (listOutsideMessages): the messages of one item, newest first, inside the reader's scope. */
export async function listOutsideMessages(ctx: UseCaseContext, query: unknown) {
  const q = parsed(SubjectQuery, query, "query");
  const s = sessionOf(ctx);
  const rows = await dbOf(ctx).pool.query(
    `SELECT id, kind, subject_type AS "subjectType", subject_id AS "subjectId", channel, to_address AS "toAddress", subject_line AS "subjectLine",
            state, drafted_by AS "draftedBy", sent_by AS "sentBy", sent_at AS "sentAt"
     FROM request WHERE entity_id = ANY($1) AND subject_type = $2 AND subject_id = $3 ORDER BY sent_at DESC NULLS FIRST, id DESC`,
    [s.entityIds, q.subjectType, q.subjectId],
  );
  return { messages: rows.rows };
}
