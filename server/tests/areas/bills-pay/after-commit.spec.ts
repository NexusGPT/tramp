import { describe, expect } from "vitest";
import { runDueSteps } from "../../../src/areas/approvals/usecases/after-commit.js";
import { call, done, lit, money, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { AreaRig } from "./area.js";
import { publishReleasePolicyRow, row } from "./area.js";
import { DECIDED_AT, decide, failedStepsOf, fakeApprovals, orderRow, ordersOfBill, releaseSubject, runOf, serviceDb, TODAY } from "./helpers.js";

/**
 * The wiring round (the lead's message after svc-approvals merged): the payment release runs through svc-approvals'
 * own decision and after-commit code (helpers.ts decide: tellSubject in the decision's transaction, then runDueSteps).
 * onDecided writes the release in the decision's transaction; the bank is called only by onCommitted, after the
 * commit, deduped on the decision key (the due row's id); the bank's idempotency key stays the order id.
 */
const BRASSERIE = SEED.bill.brasserie;

/** Brasserie Lumen's €2,493.26 in a run, released by Marc under a release policy: the order waits for its release. */
async function waitingOrder(rig: AreaRig): Promise<string> {
  const marc = await signInMarc(rig);
  publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
  const batchId = await runOf(rig, marc, [BRASSERIE]);
  done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "the order waits for its release");
  const orderId = ordersOfBill(rig, BRASSERIE)[0]!;
  expect(orderRow(rig, orderId).slice(0, 2), "control: the order waits").toEqual(["draft", "waiting"]);
  return orderId;
}

describe("bills-pay wiring round: the release after svc-approvals' commit", () => {
  row("BILL-51", "an approval whose decision rolls back never reaches the bank; a later rejection cancels the order and the bill is payable again", ["v2-bills-pay"], async (rig) => {
    const approvals = fakeApprovals("pending");
    try {
      const orderId = await waitingOrder(rig);
      const rolledBack = await decide(rig, orderId, "approved", { rollback: true });
      expect(rolledBack.told, "the subject was told inside the decision").toBe("told");
      expect(rig.seen.length, "no bank call: the approval never committed, so no after-commit step ran").toBe(0);
      expect(orderRow(rig, orderId).slice(0, 2), "the order still waits").toEqual(["draft", "waiting"]);
      await decide(rig, orderId, "rejected");
      expect(orderRow(rig, orderId)[0], "the rejection cancels it").toBe("cancelled");
      await runOf(rig, await signInMarc(rig), [BRASSERIE], "again");
      expect(rig.seen.length, "still no bank call").toBe(0);
    } finally {
      approvals.unregister();
    }
  });

  row("BILL-51", "a bank failure after the commit never undoes the approval; the job retries that decision once per run and stops at success", ["v2-bills-pay"], async (rig) => {
    const approvals = fakeApprovals("pending");
    try {
      const orderId = await waitingOrder(rig);
      rig.bank.mode = "silent";
      const decided = await decide(rig, orderId, "approved");
      expect([decided.told, decided.failedSteps], "the decision commits; its after-commit step fails on the silent bank").toEqual(["told", 1]);
      expect(orderRow(rig, orderId).slice(0, 3), "the approval stands: released, marked as possibly at the bank, never cancelled").toEqual(["draft", "released", "no_answer"]);
      expect(rig.seen.map((c) => c.idempotencyKey), "one bank call, keyed by the order id").toEqual([orderId]);

      // another decision's step for the same order (a second key) sends nothing: the send belongs to the first decision
      const other = await releaseSubject().onCommitted({ subjectId: orderId, flowState: "approved", round: 1, decisionKey: "evt_otherdecision01" }).then(() => "done", (e: unknown) => `failed: ${String(e)}`);
      expect([rig.seen.length, other], "no call for a second decision key, and nothing to fail").toEqual([1, "done"]);

      // svc-approvals' job, as it runs every minute (all due steps): one more try of that decision, the bank still silent
      await runDueSteps(serviceDb(), DECIDED_AT);
      expect([rig.seen.length, failedStepsOf(rig, orderId)], "one more call, one more failed row").toEqual([2, 2]);

      rig.bank.mode = "answer";
      await runDueSteps(serviceDb(), DECIDED_AT);
      expect(orderRow(rig, orderId).slice(0, 2), "the order is with the bank").toEqual(["handed_to_bank_app", "released"]);
      await runDueSteps(serviceDb(), DECIDED_AT);
      expect(rig.seen.map((c) => c.idempotencyKey), "three tries of one decision, each the same order id; nothing after the success").toEqual([orderId, orderId, orderId]);
    } finally {
      approvals.unregister();
    }
  });

  row("BILL-51", "five releases decided at once on the service's one pool all reach the bank (the pool is never exhausted)", ["v2-bills-pay"], async (rig) => {
    const approvals = fakeApprovals("pending");
    try {
      const marc = await signInMarc(rig);
      publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
      // Brasserie Lumen's €2,493.26 in five parts, each its own order waiting for its own release
      const cents = [49865, 49865, 49865, 49865, 49866];
      const paid = await call(rig, marc, "createPaymentOrder", { params: { billId: BRASSERIE }, body: { parts: cents.map((c) => ({ amount: money(c), date: TODAY })) } });
      done(paid, "createPaymentOrder", "five parts");
      const orderIds = rig.sql(`SELECT id FROM payment_order WHERE bill_id = ${lit(BRASSERIE)} AND release_state = 'waiting' ORDER BY part_index`).map((r) => r[0]!);
      expect(orderIds.length, "control: five orders wait for their release").toBe(5);
      rig.bank.delayMs = 200;

      let timer: NodeJS.Timeout | undefined;
      const stuck = new Promise<"stuck">((resolve) => (timer = setTimeout(() => resolve("stuck"), 30_000)));
      // the five decisions at once, then their five after-commit steps at the same moment (svc-approvals' runner holds
      // one connection for each while the step runs)
      const both = async () => {
        const told = await Promise.all(orderIds.map((id) => decide(rig, id, "approved", { steps: false })));
        await Promise.all(orderIds.map((id) => runDueSteps(serviceDb(), DECIDED_AT, id)));
        return told.map((d, i) => [d.told, failedStepsOf(rig, orderIds[i]!)]);
      };
      const outcome = await Promise.race([both(), stuck]);
      clearTimeout(timer);
      if (outcome === "stuck") {
        // free the pool so the rig can close: end the service's connections, then fail
        rig.sql(`SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()`);
        expect.fail("five releases at once still wait after 30 s: the service's pool is exhausted");
      }
      expect(outcome, "five decisions told, no step failed").toEqual(cents.map(() => ["told", 0]));
      expect(rig.seen.map((c) => c.idempotencyKey).sort(), "one bank call per order, each its own id").toEqual([...orderIds].sort());
    } finally {
      approvals.unregister();
    }
  });

  row("BILL-51", "ten releases at once never hang the service: a step that finds the pool full fails, and the job sends it later, once", ["v2-bills-pay"], async (rig) => {
    const approvals = fakeApprovals("pending");
    try {
      const marc = await signInMarc(rig);
      publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
      // svc-approvals' runner holds one of the pool's ten connections while it runs this part's step: with ten at once,
      // the step must not wait for an eleventh for ever
      const cents = [24932, 24932, 24932, 24932, 24932, 24932, 24932, 24932, 24932, 24938];
      done(await call(rig, marc, "createPaymentOrder", { params: { billId: BRASSERIE }, body: { parts: cents.map((c) => ({ amount: money(c), date: TODAY })) } }), "createPaymentOrder", "ten parts");
      const orderIds = rig.sql(`SELECT id FROM payment_order WHERE bill_id = ${lit(BRASSERIE)} AND release_state = 'waiting' ORDER BY part_index`).map((r) => r[0]!);
      expect(orderIds.length, "control: ten orders wait for their release").toBe(10);
      rig.bank.delayMs = 200;

      let timer: NodeJS.Timeout | undefined;
      const stuck = new Promise<"stuck">((resolve) => (timer = setTimeout(() => resolve("stuck"), 60_000)));
      // the ten decisions at once, then their ten after-commit steps at the same moment: ten runners hold the pool's ten
      // connections, so every step finds the pool full
      const both = async () => {
        const told = await Promise.all(orderIds.map((id) => decide(rig, id, "approved", { steps: false })));
        await Promise.all(orderIds.map((id) => runDueSteps(serviceDb(), DECIDED_AT, id)));
        return told.map((d) => d.told);
      };
      const outcome = await Promise.race([both(), stuck]);
      clearTimeout(timer);
      if (outcome === "stuck") {
        rig.sql(`SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()`);
        expect.fail("ten releases at once still wait after 60 s: the service's pool is exhausted");
      }
      expect(outcome, "ten decisions told").toEqual(cents.map(() => "told"));
      await runDueSteps(serviceDb(), DECIDED_AT); // svc-approvals' job: the steps that failed run again
      expect(orderIds.map((id) => orderRow(rig, id)[0]), "every order is with the bank").toEqual(cents.map(() => "handed_to_bank_app"));
      expect(rig.seen.map((c) => c.idempotencyKey).sort(), "one bank call per order, each its own id").toEqual([...orderIds].sort());
    } finally {
      approvals.unregister();
    }
  });
});
