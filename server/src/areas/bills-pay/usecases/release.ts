import type pg from "pg";
import type { V2 } from "@tramp/contracts";
import type { CoreDatabase } from "../../../core/index.js";
import type { ApprovalDecidedState, Ports, Session } from "../../../ports/index.js";
import { areaPort } from "../../../ports/index.js";
import { RELEASE_CONNECT_WAIT_MS, RELEASE_SUBJECT } from "../constants.js";
import { startsToday } from "../domain.js";
import type { HandOff } from "../adapters/bank.js";
import { BankNoAnswer, handToBank } from "../adapters/bank.js";
import type { Db, OrderRow } from "../adapters/postgres.js";
import { connectWithin, noteReleaseSender, orderById, releaseSenderOf, releaseStepOn, setOrder } from "../adapters/postgres.js";
import { orderStillPayable } from "./payable.js";

/** What moving an order needs: where its rows are written (a pool, or the caller's transaction), the ports, a log. */
export interface MoveDeps {
  q: Db;
  ports: Ports;
  log: (line: string) => void;
}

export type OrderHandOff = HandOff | { kind: "waiting_release"; flowId: string } | { kind: "scheduled"; date: string } | { kind: "cancelled"; why: string };

/**
 * BILL-51, read BEFORE any write: does a published payment_release policy cover this entity? When it does, the
 * approvals part must be there to hold the flow; without it this throws 501 not_built and nothing is written: a
 * payment never leaves around a release step (the lead's ruling, 15 Dec).
 */
export async function releaseNeeded(db: Db, organisationId: string, entityId: string): Promise<boolean> {
  const on = await releaseStepOn(db, organisationId, entityId);
  if (on) areaPort("approvals");
  return on;
}

/** The supplier's name the bank shows as beneficiary of an order's bill. */
export async function beneficiaryOf(db: Db, order: Pick<OrderRow, "billId">): Promise<string> {
  const r = await db.query<{ name: string }>("SELECT s.name FROM bill b JOIN supplier s ON s.id = b.supplier_id WHERE b.id = $1", [order.billId]);
  return r.rows[0]?.name ?? "";
}

/**
 * What happens to an order once its row is written and committed, in this order: a waiting release goes to the
 * approvals flow; an order with no release step dated today goes to the bank; a later one waits for its date.
 * A flow approved at once is the approvals part's to carry out: it has already told this part (onDecided in its
 * transaction, then onCommitted after its commit, before submit answers), so the order is read again and reported.
 */
export async function moveOrder(deps: MoveDeps, session: Session | null, order: OrderRow, today: string): Promise<{ order: OrderRow; handOff: OrderHandOff }> {
  if (order.releaseState === "waiting") {
    if (session === null) return { order, handOff: { kind: "waiting_release", flowId: "" } };
    const flow = await areaPort("approvals").submit({ session, subjectType: RELEASE_SUBJECT, subjectId: order.id, entityId: order.entityId, amount: order.amount as V2.Money });
    if (flow.state === "pending") return { order, handOff: { kind: "waiting_release", flowId: flow.flowId } };
    if (flow.state !== "approved") {
      const cancelled = await setOrder(deps.q, order.id, { state: "cancelled", failureCode: "release_refused", failureText: `the release flow answered ${flow.state}` });
      return { order: cancelled, handOff: { kind: "cancelled", why: `the release flow answered ${flow.state}` } };
    }
    const now = (await orderById(deps.q, order.id, false)) ?? order;
    return { order: now, handOff: await handOffOf(deps.q, now, flow.flowId, today) };
  }
  if (!startsToday(order.requestedDate, today)) {
    if (order.state === "draft") order = await setOrder(deps.q, order.id, { state: "prepared" });
    return { order, handOff: { kind: "scheduled", date: order.requestedDate ?? today } };
  }
  return handToBank(deps.q, deps.ports, order, await beneficiaryOf(deps.q, order), deps.log);
}

/**
 * What an order released by its flow's decision shows the person: still waiting (the approvals part told this part
 * nothing), scheduled or waiting for the daily job, with the bank (its link, or the details to copy), approved but not
 * sent yet (its after-commit step failed before the bank call, a full pool for one: svc-approvals' job sends it, so it
 * still shows as waiting on its release flow), or not answered by the bank (BankNoAnswer: Pay again, or the job, sends
 * the same order id again).
 */
async function handOffOf(q: Db, order: OrderRow, flowId: string, today: string): Promise<OrderHandOff> {
  if (order.releaseState === "waiting") return { kind: "waiting_release", flowId };
  if (order.state === "cancelled") return { kind: "cancelled", why: order.failureText ?? "cancelled" };
  if (order.state === "prepared") return { kind: "scheduled", date: order.requestedDate ?? today };
  if (order.state === "handed_to_bank_app" && order.bankLink !== null) return { kind: "bank_link", url: order.bankLink };
  if (order.state === "handed_to_bank_app") return { kind: "copy_details", beneficiary: await beneficiaryOf(q, order), iban: order.toIban, reference: order.reference, amount: order.amount };
  if (order.failureCode !== "no_answer") return { kind: "waiting_release", flowId };
  throw new BankNoAnswer(order.id, new Error(`the bank did not answer order ${order.id} after its release; it is sent again with the same id`));
}

/**
 * The approvals part's call at the end of a payment_release flow (registered by wireReleaseApprovals), inside the
 * decision's own transaction `db`, under its savepoint. Database writes only: no bank call happens here.
 * - Rejected or changes requested: an order still waiting is cancelled (the bill is payable again). An order already
 *   released is never cancelled.
 * - Approved: the order is released. Its bill is checked again on this transaction (it sees the decision's own
 *   writes): if it may not be paid now, the order waits as `prepared` with the reason, for the daily job; an order
 *   dated later waits as `prepared` for its date (the daily job's); an order due today stays `draft`, which only
 *   onCommitted sends, after the decision commits. A decision that rolls back takes the release with it.
 */
export async function onReleaseDecided(deps: Pick<AfterDecisionDeps, "log">, input: { subjectId: string; flowState: ApprovalDecidedState; db: pg.PoolClient }, today: string): Promise<void> {
  const locked = await orderById(input.db, input.subjectId, true);
  if (locked === null || locked.releaseState !== "waiting" || !["draft", "prepared"].includes(locked.state)) {
    deps.log(`bills-pay release ${input.subjectId}: ${locked === null ? "no such order" : `already ${locked.state}/${locked.releaseState}`}; nothing to do`);
    return;
  }
  if (input.flowState !== "approved") {
    await setOrder(input.db, locked.id, { state: "cancelled", failureCode: "release_refused", failureText: `the release flow ended ${input.flowState}` });
    return;
  }
  const still = await orderStillPayable(input.db, locked);
  if ("why" in still) {
    await setOrder(input.db, locked.id, { releaseState: "released", state: "prepared", requestedDate: locked.requestedDate ?? today, failureText: `waits: ${still.why}`.slice(0, 500) });
    deps.log(`bills-pay release ${locked.id}: released, not sent: ${still.why}`);
    return;
  }
  await setOrder(input.db, locked.id, { releaseState: "released", state: startsToday(locked.requestedDate, today) ? "draft" : "prepared" });
}

export interface AfterDecisionDeps {
  /** The service's own database: the send is claimed there, apart from the decision's transaction. */
  db: CoreDatabase;
  ports: Ports;
  log: (line: string) => void;
}

/**
 * svc-approvals' after-commit step of an approved release (onCommitted): the decision HAS committed. Once per order:
 * the order row is locked in a short transaction of this part's own, on ONE connection of the service's pool (no
 * second one is borrowed while it is held; none within RELEASE_CONNECT_WAIT_MS fails the step, for svc-approvals' job). Only a released `draft` order is sent; the first decision key that sends
 * it is written before the bank call (event_log `bills-pay.release_sent`), and a step of another decision then sends
 * nothing: two decisions, a replay or two runners at once make one call. The same key again (svc-approvals' job
 * after a failure) sends the same order id again. The bill is checked again first: if it may not be paid now, the
 * order waits as `prepared` for the daily job. Then the bank call, its idempotency key the order id. A bank that does
 * not answer, or an answer not recorded, is thrown: svc-approvals keeps the decision, writes a failed row and its job
 * tries this step again.
 */
export async function releaseAfterDecision(deps: AfterDecisionDeps, input: { orderId: string; decisionKey: string }, today: string): Promise<void> {
  const client = await connectWithin(deps.db.pool, RELEASE_CONNECT_WAIT_MS);
  let claimed: { order: OrderRow; beneficiary: string } | null = null;
  try {
    await client.query("BEGIN");
    try {
      claimed = await claimSend(client, input, deps.ports.clock.now(), today, deps.log);
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    }
  } finally {
    client.release();
  }
  if (claimed === null) return;
  await handToBank(deps.db.pool, deps.ports, claimed.order, claimed.beneficiary, deps.log);
}

async function claimSend(
  client: pg.PoolClient,
  input: { orderId: string; decisionKey: string },
  now: string,
  today: string,
  log: (line: string) => void,
): Promise<{ order: OrderRow; beneficiary: string } | null> {
  const order = await orderById(client, input.orderId, true);
  if (order === null || order.releaseState !== "released" || order.state !== "draft") {
    log(`bills-pay release ${input.orderId}: ${order === null ? "no such order" : `${order.state}/${order.releaseState}`}; nothing to send`);
    return null;
  }
  const sender = await releaseSenderOf(client, order.id);
  if (sender !== null && sender !== input.decisionKey) {
    log(`bills-pay release ${order.id}: sent by decision ${sender}; nothing to send for ${input.decisionKey}`);
    return null;
  }
  const still = await orderStillPayable(client, order);
  if ("why" in still) {
    await setOrder(client, order.id, { state: "prepared", requestedDate: order.requestedDate ?? today, failureText: `waits: ${still.why}`.slice(0, 500) });
    log(`bills-pay release ${order.id}: released, not sent: ${still.why}`);
    return null;
  }
  if (sender === null) await noteReleaseSender(client, order.id, input.decisionKey, now);
  return { order, beneficiary: await beneficiaryOf(client, order) };
}
