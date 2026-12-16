import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { SubjectIn, requireSubject } from "../comments.js";

export const SubscriptionBody = SubjectIn.extend({ state: z.enum(["subscribed", "unsubscribed"]) }).strict();

/** PUT /v1/comments/subscription: follow or mute one thread. */
export async function setCommentSubscription(ctx: UseCaseContext, body: z.infer<typeof SubscriptionBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const entityId = await requireSubject(db, session, body);
  await db.query(
    `INSERT INTO comment_subscription (organisation_id, entity_id, subject_type, subject_id, person_id, state) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (subject_id, person_id) DO UPDATE SET state = EXCLUDED.state`,
    [session.organisationId, entityId, body.subjectType, body.subjectId, session.personId, body.state],
  );
  return { id: body.subjectId, subjectType: body.subjectType, subjectId: body.subjectId, state: body.state };
}
