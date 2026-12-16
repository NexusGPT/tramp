import { notFound, type CoreDatabase } from "../../../core/index.js";
import type { Session } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { flowOfSubject } from "../store/flows.js";
import { syncBills, withTransaction } from "./common.js";
import { decideIn } from "./decide.js";
import { afterCommit } from "./after-commit.js";

/**
 * `approvals.decide` of the area port (ports/v2 AreaPorts, asked by svc-notices and svc-mobile-home): approve or
 * reject the step waiting now on a subject's flow as the session's person, with the very checks of the routes (who
 * may act, own item, delegates, bill guards, warnings). A chat button shows no warning: a bill with a warning answers
 * conflict and is approved on its screen. A reject carries its reason (APR-48).
 */
export interface PortDecideInput {
  session: Session;
  subjectType: string;
  subjectId: string;
  verdict: "approve" | "reject";
  comment?: string | null;
}

export async function decideFromPort(db: CoreDatabase, clock: { now(): string; today(): string }, input: PortDecideInput): Promise<{ flowId: string; state: string }> {
  const reason = input.comment?.trim() ? input.comment.trim().slice(0, 500) : null;
  if (input.verdict === "reject" && reason === null) throw new ApiFailure("invalid", "a reject carries its reason (comment)", { fields: [{ path: "/comment", problem: "a reason is required" }] });
  const now = clock.now();
  const today = clock.today();
  const { session } = input;
  const flowId = await withTransaction(db, async (client) => {
    if (input.subjectType === "bill") await syncBills(client, session, now, [input.subjectId]);
    const flow = await flowOfSubject(client, session.organisationId, input.subjectType, input.subjectId);
    if (flow === null) throw notFound();
    await decideIn(client, session, { now, today }, flow.id, input.verdict === "approve" ? "approved" : "rejected", { taskId: null, warningsShown: [], reason, asException: false, widen: true });
    return flow.id;
  });
  await afterCommit(db, now, input.subjectId);
  const after = await flowOfSubject(db.pool, session.organisationId, input.subjectType, input.subjectId);
  return { flowId, state: after?.state ?? "pending" };
}
