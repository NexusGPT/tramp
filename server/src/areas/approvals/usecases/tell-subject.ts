import type pg from "pg";
import { newId } from "../../../core/index.js";
import { notifyApprovalDecided, type ApprovalDecidedState } from "../../../ports/v2/index.js";
import { noteDue } from "./after-commit.js";

/**
 * THE call at each flow end (approved, rejected, changes requested), inside the decision's transaction, so the
 * subject's update commits with the decision (core-seams-v2 registerApprovalSubject). The handler runs under a
 * savepoint: when it fails (a bank that does not answer while a payment release is handed over), its own writes are
 * undone and the decision still commits; one event-log row `approvals.subject_not_told` names the subject and the
 * error, and the subject's part reads the flow again through the port's stateOf.
 */
export interface FlowEnd {
  organisationId: string;
  personId: string | null;
  subjectType: string;
  subjectId: string;
  flowState: ApprovalDecidedState;
  round: number;
  flowId: string;
  entityId: string;
  at: string;
}

export async function tellSubject(client: pg.PoolClient, end: FlowEnd): Promise<"told" | "no_handler" | "failed"> {
  // the step after the commit is due with the decision, before the subject is told: a failing onDecided never drops it
  await noteDue(client, end);
  await client.query("SAVEPOINT approval_subject");
  try {
    const told = await notifyApprovalDecided({ subjectType: end.subjectType, subjectId: end.subjectId, flowState: end.flowState, round: end.round, db: client });
    await client.query("RELEASE SAVEPOINT approval_subject");
    return told ? "told" : "no_handler";
  } catch (e) {
    await client.query("ROLLBACK TO SAVEPOINT approval_subject");
    const detail = { subjectType: end.subjectType, flowState: end.flowState, round: end.round, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
    await client.query(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, $3, 'approvals.subject_not_told', $4, $5, $6)`, [
      newId("event_log"), end.organisationId, end.personId, end.subjectId, end.at, JSON.stringify(detail),
    ]);
    return "failed";
  }
}
