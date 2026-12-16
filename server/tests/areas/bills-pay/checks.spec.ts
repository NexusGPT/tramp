import { describe, expect } from "vitest";
import { openDatabase } from "../../../src/core/index.js";
import { call, count, done, idOf, lit, money, refused, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import { callsTo, publishReleasePolicyRow, row } from "./area.js";
import { decide, fakeApprovals, orderRow, ordersOfBill, refusingGuard, runOf, stageOf, TODAY } from "./helpers.js";

/**
 * The checks the 16 Dec read found WEAK (plan-v2/review-svc-bills-pay-tests.md, "Tests to strengthen" of the lead's
 * round): each test names the broken version it turns red (MUTATIONS.md M6 to M25).
 */
const ELEC = SEED.bill.elec;
const BRASSERIE = SEED.bill.brasserie;

describe("bills-pay checks: approvals and guards before any write (M6, M7, M8)", () => {
  row("BILL-41", "a bill approval guard that refuses stops Pay and a run before any write", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const unregister = refusingGuard([ELEC], "overbilled against its purchase order (test guard)");
    try {
      const pay = await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} });
      refused(pay, "not_allowed", "Pay refused by the guard");
      expect(pay.text, "the answer carries the guard's text").toContain("overbilled against its purchase order");
      refused(await call(rig, marc, "createPaymentRun", { body: { name: "guarded", billIds: [ELEC] } }), "not_allowed", "a run refused by the guard");
    } finally {
      unregister();
    }
    expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(ELEC)}`), "no order written").toBe(0);
    expect(count(rig, "SELECT count(*) FROM payment_batch WHERE kind = 'bill_run'"), "no run written").toBe(0);
    expect(rig.seen.length, "no bank call").toBe(0);
  });

  row("BILL-41", "Pay (version 2 path) refuses a bill at to_pay whose approvals were reset", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    rig.sql(`UPDATE approval SET reset = true WHERE bill_id = ${lit(ELEC)}`);
    refused(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "not_allowed", "Pay with no live approval");
    refused(await call(rig, marc, "createPaymentRun", { body: { name: "reset", billIds: [ELEC] } }), "not_allowed", "a run with no live approval");
    expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(ELEC)}`), "no order").toBe(0);
    expect(rig.seen.length, "no bank call").toBe(0);
  });
});

describe("bills-pay checks: the open amount counts live orders and credits (M9, M10)", () => {
  row("BILL-52", "a second part above what is left after a live part is refused", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const pay = (cents: number) => call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: { parts: [{ amount: money(cents), date: TODAY }] } });
    done(await pay(100000), "createPaymentOrder", "a first part of €1,000.00 on €1,092.18");
    refused(await pay(9219), "invalid", "€92.19 while €92.18 is left");
    done(await pay(9218), "createPaymentOrder", "control: exactly what is left");
    expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(ELEC)}`), "two part orders").toBe(2);
  });

  row("BILL-55", "a credit applied to a bill lowers what Pay may pay", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const credit = await call(rig, marc, "addCredit", { body: { supplierId: SEED.supplier.brasserie, number: "CN-TEST-1", amount: money(10000) } });
    done(credit, "addCredit", "a €100.00 credit note of Brasserie Lumen");
    const creditId = idOf(credit.body, "supplier_credit", "addCredit");
    done(await call(rig, marc, "applyCredit", { params: { creditId }, body: { billId: BRASSERIE, amount: money(10000) } }), "applyCredit", "applied to the €2,493.26 bill");
    refused(await call(rig, marc, "createPaymentOrder", { params: { billId: BRASSERIE }, body: { parts: [{ amount: money(239327), date: TODAY }] } }), "invalid", "one cent above the bill less its credit");
    done(await call(rig, marc, "createPaymentOrder", { params: { billId: BRASSERIE }, body: {} }), "createPaymentOrder", "control: the whole amount left");
    expect(callsTo(rig, SEED.iban.brasserie).map((c) => c.amount.cents), "the bank is asked for €2,393.26").toEqual([239326]);
  });
});

describe("bills-pay checks: the release decision (M12, M15, M16, M18, M19)", () => {
  for (const ending of ["rejected", "changes_requested"] as const) {
    row("BILL-51", `a release flow ending ${ending} cancels the order and the bill is payable again`, ["v2-bills-pay"], async (rig) => {
      const marc = await signInMarc(rig);
      publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
      const approvals = fakeApprovals("pending");
      try {
        const batchId = await runOf(rig, marc, [BRASSERIE]);
        done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "the order waits for its release");
        const orderId = ordersOfBill(rig, BRASSERIE)[0]!;
        await decide(rig, orderId, ending);
        expect(orderRow(rig, orderId)[0], `${ending}: the order is cancelled`).toBe("cancelled");
        expect(rig.seen.length, "no bank call").toBe(0);
        await runOf(rig, marc, [BRASSERIE], "again");
        expect(ordersOfBill(rig, BRASSERIE).length, "the bill is payable again: a new order").toBe(2);
      } finally {
        approvals.unregister();
      }
    });
  }

  row("BILL-51", "a release decision whose bank call gets no answer keeps the approval; a retry sends the same id", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
    const approvals = fakeApprovals("pending");
    try {
      const batchId = await runOf(rig, marc, [BRASSERIE]);
      done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "the order waits for its release");
      const orderId = ordersOfBill(rig, BRASSERIE)[0]!;
      rig.bank.mode = "silent";
      const decided = await decide(rig, orderId, "approved"); // the decision commits; its after-commit step fails
      expect([decided.told, decided.failedSteps], "the decision is told; its after-commit step reports the silent bank, so svc-approvals' job retries it").toEqual(["told", 1]);
      expect(orderRow(rig, orderId).slice(0, 3), "approved and kept: released, marked as possibly at the bank").toEqual(["draft", "released", "no_answer"]);
      rig.bank.mode = "answer";
      done(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [orderId] } }), "retryPaymentOrders", "the retry");
      expect(rig.seen.map((c) => c.idempotencyKey), "the same id twice; the bank replays it").toEqual([orderId, orderId]);
    } finally {
      approvals.unregister();
    }
  });

  row("BILL-51", "two release decisions at once make one bank call", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
    const approvals = fakeApprovals("pending");
    try {
      const batchId = await runOf(rig, marc, [BRASSERIE]);
      done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "the order waits for its release");
      const orderId = ordersOfBill(rig, BRASSERIE)[0]!;
      rig.bank.delayMs = 300;
      // two approvals of the same order at once, each its own flow, decision transaction and after-commit step
      const both = await Promise.all([decide(rig, orderId, "approved"), decide(rig, orderId, "approved")]);
      expect(both.map((d) => [d.told, d.failedSteps]), "both decisions told, no step failed").toEqual([["told", 0], ["told", 0]]);
      expect(rig.seen.map((c) => c.idempotencyKey), "one bank call").toEqual([orderId]);
    } finally {
      approvals.unregister();
    }
  });

  row("BILL-54", "Pay (version 2 path) after a bank that did not answer sends the same order id again", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    rig.bank.mode = "silent";
    refused(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "upstream_down", "a silent bank");
    rig.bank.mode = "answer";
    done(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "createPaymentOrder", "Pay again");
    const orders = ordersOfBill(rig, ELEC);
    expect(orders.length, "one order").toBe(1);
    expect(rig.seen.map((c) => c.idempotencyKey), "the same id twice").toEqual([orders[0], orders[0]]);
  });
});

describe("bills-pay checks: no route marks a bill paid without a bank sighting (M25)", () => {
  row("BILL-54", "after Pay and after a run's release the bill stays to pay until the bank shows the payment", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    done(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "createPaymentOrder", "Pay Elec Benelux");
    expect(stageOf(rig, ELEC), "after Pay").toBe("to_pay");
    const batchId = await runOf(rig, marc, [BRASSERIE]);
    done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "release Brasserie Lumen");
    expect(stageOf(rig, BRASSERIE), "after a release").toBe("to_pay");
  });
});
