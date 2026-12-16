import { expect } from "vitest";
import type { CoreDatabase } from "../../../src/core/index.js";
import { runDueSteps } from "../../../src/areas/approvals/usecases/after-commit.js";
import { tellSubject } from "../../../src/areas/approvals/usecases/tell-subject.js";
import { releaseDatabaseOf } from "../../../src/areas/bills-pay/wiring.js";
import type { ApprovalDecidedState, BillApprovalGuard } from "../../../src/ports/index.js";
import { approvalSubjectOf, areaPort, registerAreaPort, registerBillApprovalGuard } from "../../../src/ports/index.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import { call, done, idOf, lit } from "../../high-risk/v2/payables/kit.js";
import type { AreaRig } from "./area.js";

/** The demo clock's today (tests/high-risk/rig.ts DEMO_TODAY). */
export const TODAY = "2026-11-17";

/** A run of these bills, made by `who`; answers its pbt_ id. */
export async function runOf(rig: AreaRig, who: SignedIn, billIds: string[], name = "test run"): Promise<string> {
  const run = await call(rig, who, "createPaymentRun", { body: { name, billIds } });
  done(run, "createPaymentRun", `a run of ${billIds.join(", ")}`);
  return idOf(run.body, "payment_batch", "createPaymentRun");
}

/** The order ids of a bill, oldest first. */
export function ordersOfBill(rig: AreaRig, billId: string): string[] {
  return rig.sql(`SELECT id FROM payment_order WHERE bill_id = ${lit(billId)} ORDER BY created_at, id`).map((r) => r[0]!);
}

/** One column set of one order: [state, release_state, failure_code, batch_id]. */
export function orderRow(rig: AreaRig, orderId: string): string[] {
  return rig.sql(`SELECT state, release_state, coalesce(failure_code, ''), coalesce(batch_id, '') FROM payment_order WHERE id = ${lit(orderId)}`)[0] ?? [];
}

export function stageOf(rig: AreaRig, billId: string): string {
  return rig.sql(`SELECT stage FROM bill WHERE id = ${lit(billId)}`)[0]?.[0] ?? "";
}

/** The registered payment_release subject with svc-approvals' after-commit step (areas/approvals/usecases/after-commit.ts). */
export type ReleaseSubject = {
  onDecided(input: { subjectId: string; flowState: ApprovalDecidedState; round: number; db: import("pg").PoolClient }): Promise<void>;
  onCommitted(input: { subjectId: string; flowState: ApprovalDecidedState; round: number; decisionKey: string }): Promise<void>;
};
export function releaseSubject(): ReleaseSubject {
  const subject = approvalSubjectOf("payment_release") as unknown as ReleaseSubject | undefined;
  expect(subject, "the part registered the payment_release subject (wireReleaseApprovals)").toBeDefined();
  expect(typeof subject!.onCommitted, "with svc-approvals' after-commit step").toBe("function");
  return subject!;
}

/** The service's own database (the route file's r.db): the one pool the approvals part and this part share. */
export function serviceDb(): CoreDatabase {
  const db = releaseDatabaseOf();
  expect(db, "the route file wired the service's database").not.toBeNull();
  return db!;
}

/** When the test's decisions happen (the demo clock's today). */
export const DECIDED_AT = `${TODAY}T10:00:00+01:00`;
let flows = 0;

/**
 * The approvals part's end of a payment_release flow, through svc-approvals' own code on the service's pool: in the
 * decision's transaction tellSubject (the due rows of the after-commit step, then onDecided under a savepoint), which
 * commits or rolls back; then runDueSteps for this order, as svc-approvals' afterCommit and its job run it (onCommitted
 * with the decision key, the due row's id). A failed step never undoes the decision: it is counted, not thrown.
 * `steps: false` leaves the after-commit steps due (a test then runs several at the same moment).
 */
export async function decide(
  rig: AreaRig,
  orderId: string,
  flowState: ApprovalDecidedState,
  opts: { rollback?: boolean; flowId?: string; steps?: boolean } = {},
): Promise<{ told: string; failedSteps: number }> {
  releaseSubject();
  const [entityId, organisationId] = rig.sql(`SELECT o.entity_id, e.organisation_id FROM payment_order o JOIN entity e ON e.id = o.entity_id WHERE o.id = ${lit(orderId)}`)[0]!;
  const db = serviceDb();
  const client = await db.pool.connect();
  let told: string;
  try {
    await client.query("BEGIN");
    told = await tellSubject(client, {
      organisationId: organisationId!, personId: null, subjectType: "payment_release", subjectId: orderId, flowState, round: 1,
      flowId: opts.flowId ?? `aflw_testflow${String((flows += 1)).padStart(4, "0")}`, entityId: entityId!, at: DECIDED_AT,
    });
    await client.query(opts.rollback === true ? "ROLLBACK" : "COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
  if (opts.steps !== false) await runDueSteps(db, DECIDED_AT, orderId);
  return { told, failedSteps: failedStepsOf(rig, orderId) };
}

async function approveAtOnce(subjectType: string, subjectId: string, entityId: string, organisationId: string): Promise<void> {
  const db = serviceDb();
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await tellSubject(client, { organisationId, personId: null, subjectType, subjectId, flowState: "approved", round: 1, flowId: `aflw_testflow${String((flows += 1)).padStart(4, "0")}`, entityId, at: DECIDED_AT });
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
  await runDueSteps(db, DECIDED_AT, subjectId);
}

/** How many times the after-commit step of this order's decisions failed (svc-approvals' failed rows). */
export function failedStepsOf(rig: AreaRig, orderId: string): number {
  return Number(
    rig.sql(
      `SELECT count(*) FROM event_log f JOIN event_log d ON d.id = f.record_id
        WHERE f.action = 'approvals.after_commit_failed' AND d.action = 'approvals.after_commit_due' AND d.detail->>'subjectId' = ${lit(orderId)}`,
    )[0]![0],
  );
}

/**
 * A stand-in for the approvals part's submit, answering `state`; it records what was submitted. svc-approvals is merged
 * and registers the real port once per process: the stand-in replaces that port's submit and puts it back when done.
 */
export function fakeApprovals(state: "pending" | "approved" | "rejected"): { submitted: string[]; unregister: () => void } {
  const submitted: string[] = [];
  const submit = async (i: { subjectType: string; subjectId: string; entityId: string; session: { organisationId: string } }) => {
    submitted.push(`${i.subjectType}:${i.subjectId}`);
    // as svc-approvals' submitSubject does for a flow approved at once: the subject is told in its transaction, then
    // its after-commit step runs, before submit answers
    if (state === "approved") await approveAtOnce(i.subjectType, i.subjectId, i.entityId, i.session.organisationId);
    return { flowId: "aflw_testflow01", state };
  };
  let real: { submit: unknown } | null = null;
  try {
    real = areaPort("approvals") as unknown as { submit: unknown };
  } catch {
    real = null;
  }
  if (real !== null) {
    const port = real;
    const original = port.submit;
    port.submit = submit;
    return { submitted, unregister: () => void (port.submit = original) };
  }
  const unregister = registerAreaPort("approvals", { submit, stateOf: async () => null } as unknown as Parameters<typeof registerAreaPort<"approvals">>[1]);
  return { submitted, unregister };
}

/** A bill approval guard that refuses these bills with a text; unregister when done. */
export function refusingGuard(billIds: string[], text: string): () => void {
  const guard: BillApprovalGuard = async ({ billId }) => (billIds.includes(billId) ? { refuse: text } : null);
  return registerBillApprovalGuard(guard);
}

/**
 * An order the bank later reports FAILED: released and handed to the bank normally, then set `failed` by SQL in place
 * of the bank job that reads the failure. The retryable kind of order: a bank REFUSAL now hands the order to the person
 * as copy details, a live order (the lead's ruling of 16 Dec), never retried.
 */
export async function failedOrder(rig: AreaRig, who: SignedIn, billId: string): Promise<string> {
  const batchId = await runOf(rig, who, [billId], "to fail");
  done(await call(rig, who, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "the order goes to the bank");
  const id = ordersOfBill(rig, billId)[0]!;
  rig.sql(`UPDATE payment_order SET state = 'failed', failure_code = 'failed', failure_text = 'the bank reported the transfer failed (test stand-in)' WHERE id = ${lit(id)}`);
  return id;
}
