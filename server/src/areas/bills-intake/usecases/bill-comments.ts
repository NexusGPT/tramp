import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { idOf } from "../input.js";
import { newV2Id } from "../store.js";
import { billInScope, partsOf } from "./kit.js";

/**
 * GET and POST /v1/bills/{billId}/comments (listBillComments, addBillComment): `comment` rows of expenses.md with
 * subject_type `bill` (bill-pay.md section 5). 0003's `comment` has no `subject_type` column (a generator misread named
 * it `notifications`): until schema-seams-v2 fixes it the store answers 501 naming the column. A comment to the
 * supplier is an `outside_message` of notifications.md that needs its tap token: that part (svc-notices) owns the
 * message, so `toSupplier` answers 501 naming it until it lands; without the tap token it is `not_allowed`.
 */
export const AddCommentBody = z
  .object({
    body: z.string().trim().min(1).max(5000),
    mentions: z.array(idOf("per")).max(50).default([]),
    toSupplier: z.object({ tapToken: z.string().min(1).optional() }).strict().optional(),
  })
  .strict();

const VIEW = `id, author_kind AS "authorKind", author_id AS "authorId", text, mentions, document_ids AS "documentIds", edited_at AS "editedAt"`;

export async function listBillComments(ctx: UseCaseContext, billId: string) {
  const { session, sql } = partsOf(ctx);
  const bill = await billInScope(sql, session, billId);
  const rows = await sql(`SELECT ${VIEW} FROM comment WHERE organisation_id = $1 AND subject_type = 'bill' AND subject_id = $2 AND deleted_at IS NULL ORDER BY id`, [session.organisationId, bill.id]);
  return { billId: bill.id, comments: rows };
}

export async function addBillComment(ctx: UseCaseContext, billId: string, body: z.infer<typeof AddCommentBody>) {
  const { session, sql } = partsOf(ctx);
  const bill = await billInScope(sql, session, billId);
  if (body.toSupplier !== undefined) {
    if (body.toSupplier.tapToken === undefined) throw new ApiFailure("not_allowed", "a message to a supplier leaves only after a person's tap: send its tap token");
    throw new ApiFailure("not_built", "a comment to the supplier is an outside_message of svc-notices, which is not merged yet");
  }
  if (body.mentions.length > 0) {
    const found = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM person WHERE organisation_id = $1 AND id = ANY($2::text[])`, [session.organisationId, body.mentions]);
    if (found[0]?.n !== new Set(body.mentions).size) throw new ApiFailure("invalid", "a mentioned person is not in the organisation", { fields: [{ path: "/body/mentions", problem: "unknown person" }] });
  }
  const rows = await sql(
    `INSERT INTO comment (id, organisation_id, entity_id, subject_type, subject_id, author_kind, author_id, text, format, mentions, document_ids)
     VALUES ($1, $2, $3, 'bill', $4, 'person', $5, $6, 'plain', $7, '{}') RETURNING ${VIEW}`,
    [newV2Id("cmt"), session.organisationId, bill.entity_id, bill.id, session.personId, body.body, body.mentions],
  );
  return rows[0];
}
