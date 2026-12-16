import type { Q } from "../domain/subjects.js";
import type { Session } from "../../../ports/context.js";
import { billFlowView } from "../bill/chain.js";
import { BILL_SELECT, chainInputFor, chainOf, loadBillContext, sqlOn, type BillContext, type BillRowDb } from "../bill/v1.js";
import { approvalBillsOf } from "../bill/approval-total.js";
import { flowsWhere, tasksOf } from "../store/flows.js";
import { isV1Rule } from "../bill/adopt.js";
import { versionById } from "../store/policies.js";
import { isV1BillFlow } from "./decide.js";

/**
 * Rule 7 and APR-35, the check the removal of a person needs (version 1's removePerson and security-roles.md's
 * deactivate call it: a core seam): the open items that, once the person is gone, would have nobody but their
 * creator for the step waiting now. Bills under version 1's rule are read from version 1's rows; engine flows from
 * their waiting task. Lone mode after the removal does not count: the creator approving alone is the case refused.
 */
export async function removalBlockers(q: Q, input: { organisationId: string; personId: string }): Promise<{ count: number; subjectIds: string[] }> {
  const entities = (await q.query<{ id: string }>(`SELECT id FROM entity WHERE organisation_id = $1`, [input.organisationId])).rows.map((r) => r.id);
  const session: Session = { personId: input.personId, organisationId: input.organisationId, access: { role: "finance_lead", scope: { kind: "organisation" } }, loneMode: false, entityIds: entities };
  const sql = sqlOn(q);
  const blocked: string[] = [];

  const flows = await flowsWhere(q, input.organisationId, `state = 'pending'`, []);
  const tasks = await tasksOf(q, input.organisationId, flows.map((f) => f.id));
  const engineBills = new Set<string>();
  const adopted = new Set<string>();
  const v1Version = new Map<string, boolean>();
  for (const flow of flows) {
    const own = tasks.filter((t) => t.flowId === flow.id);
    if (flow.subjectType === "bill" && !v1Version.has(flow.policyVersionId)) {
      const v = await versionById(q, input.organisationId, flow.policyVersionId);
      v1Version.set(flow.policyVersionId, v !== null && isV1Rule(v));
    }
    // a bill on version 1's rule, in the mirror's form or still in the seed's (read by the chain below)
    if (isV1BillFlow(flow, own) || v1Version.get(flow.policyVersionId) === true) {
      adopted.add(flow.subjectId);
      continue;
    }
    if (flow.subjectType === "bill") engineBills.add(flow.subjectId);
    const current = own.filter((t) => t.state === "waiting").sort((a, b) => a.position - b.position)[0];
    if (current === undefined || !current.eligibleIds.includes(input.personId)) continue;
    const left = current.eligibleIds.filter((id) => id !== input.personId && id !== flow.creatorId && id !== flow.requesterId);
    if (left.length === 0) blocked.push(flow.subjectId);
  }

  const bills = (await approvalBillsOf(await sql<BillRowDb>(`${BILL_SELECT} WHERE entity_id = ANY($1::text[]) AND stage = 'to_approve' ORDER BY id`, [entities]))).bills.filter((b) => !engineBills.has(b.id));
  const c = await loadBillContext(sql, session, bills);
  const without: BillContext = { ...c, people: c.people.map((p) => (p.id === input.personId ? { ...p, status: "removed" as const } : p)) };
  for (const bill of bills) {
    // Two rules, in force until version 1's submit opens flows itself:
    // a bill whose flow version 2 opened reads approvals.md's chain (step 1 may open, HR-APR-05); one it never
    // opened reads version 1's (blocked from step 1 when only step 2 lacks a finance lead, SET-008).
    const able = (ctx: BillContext) => {
      const input = chainInputFor(ctx, bill);
      if (adopted.has(bill.id)) {
        const v = billFlowView(input);
        return v.current !== null && (v.steps[v.current]?.eligible ?? []).some((id) => id !== bill.createdBy);
      }
      const chain = chainOf(input);
      return chain.open && chain.currentStep !== null && [...chain.mayGive[chain.currentStep]].some((id) => id !== bill.createdBy);
    };
    if (able(c) && !able(without)) blocked.push(bill.id);
  }
  return { count: blocked.length, subjectIds: blocked };
}
