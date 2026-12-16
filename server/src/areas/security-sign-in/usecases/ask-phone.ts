import type { CoreDatabase } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { areaPort } from "../../../ports/v2/index.js";
import { SIGN_IN_APPROVAL_SECONDS } from "../constants.js";
import { approvalIdFor, openApproval } from "../stores/approval-store.js";
import type { SignInPerson } from "../stores/person-store.js";

/**
 * SEC-20: the iPhone approval request, pushed through the notices port; the computer shows its number. F3: its id is
 * derived from the ONE pending sign-in it belongs to (approvalIdFor), so no other pending sign-in can present it.
 */
export async function askPhone(ctx: UseCaseContext, db: CoreDatabase, person: SignInPerson, now: string, pendingHash: string): Promise<{ id: string; number: number }> {
  const a = await openApproval(db, { id: approvalIdFor(pendingHash), organisationId: person.organisationId, personId: person.id, app: "web", now, expiresAt: new Date(Date.parse(now) + SIGN_IN_APPROVAL_SECONDS * 1000).toISOString() });
  try {
    await areaPort("notices").send({ organisationId: person.organisationId, entityId: null, recipientPersonId: person.id, kind: "sign_in_request", subjectType: "sign_in_approval", subjectId: a.id, facts: { choices: a.choices, expiresAt: a.expiresAt }, dedupeKey: `sign_in_request:${a.id}` });
  } catch (error) {
    console.error(`sign-in request push for ${a.id} not sent: ${(error as Error).message}`);
  }
  return { id: a.id, number: a.numberShown };
}
