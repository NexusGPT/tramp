import { describe, expect } from "vitest";
import { call, count, done, lit, refused, runAreaJobs, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import { callsTo, publishReleasePolicyRow, row } from "./area.js";
import { decide, failedOrder, fakeApprovals, orderRow, ordersOfBill, refusingGuard, runOf, stageOf, TODAY } from "./helpers.js";

/**
 * The code faults of the independent read of 16 Dec (plan-v2/review-svc-bills-pay-tests.md "Code faults no test
 * covers", items 1 to 5) and ENT-HR-04's paying account: each test fails on the faulty code and passes on the fix.
 * Seed of 17 Nov 2026, entity Aurore: Elec Benelux €1,092.18 and Brasserie Lumen €2,493.26, both approved (to_pay);
 * Delvaux €1,633.46 waits at step 1 (to_approve).
 */
const ELEC = SEED.bill.elec;
const BRASSERIE = SEED.bill.brasserie;

describe("bills-pay faults of the 16 Dec read: a retry's replacement order passes every check of a first order", () => {
  row("BILL-67", "a replacement for a failed order is refused while the supplier or the bill is held", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const refusedOrder: string | undefined = await failedOrder(rig, marc, ELEC);
    expect(orderRow(rig, refusedOrder!)[0], "the first order failed at the bank").toBe("failed");

    rig.sql(`UPDATE supplier SET status = 'on_hold' WHERE id = ${lit(SEED.supplier.elec)}`);
    refused(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [refusedOrder!] } }), "conflict", "retry while Elec Benelux is on hold");
    rig.sql(`UPDATE supplier SET status = 'active' WHERE id = ${lit(SEED.supplier.elec)}; UPDATE bill SET held = true WHERE id = ${lit(ELEC)}`);
    refused(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [refusedOrder!] } }), "conflict", "retry while the bill is held");
    expect(ordersOfBill(rig, ELEC).length, "no replacement order was written").toBe(1);
    expect(callsTo(rig, SEED.iban.elecBenelux).length, "no second bank call").toBe(1);

    rig.sql(`UPDATE bill SET held = false WHERE id = ${lit(ELEC)}`);
    done(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [refusedOrder!] } }), "retryPaymentOrders", "control: the retry once nothing is held");
    expect(callsTo(rig, SEED.iban.elecBenelux).length, "control: the replacement goes to the bank").toBe(2);
  });

  row("BILL-67", "a replacement for a failed order goes through the release step", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    await failedOrder(rig, marc, BRASSERIE);
    publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
    const approvals = fakeApprovals("pending");
    try {
      const failed = ordersOfBill(rig, BRASSERIE)[0]!;
      done(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [failed] } }), "retryPaymentOrders", "the retry, a release policy now on");
      // the replacement by its link to the failed order: both rows carry the demo clock's time, so their order is the ids'
      const replacement = rig.sql(`SELECT id FROM payment_order WHERE replaces_id = ${lit(failed)}`)[0]![0]!;
      expect(orderRow(rig, replacement).slice(0, 2), "the replacement waits for its release").toEqual(["draft", "waiting"]);
      expect(approvals.submitted, "the replacement went to the approvals flow").toEqual([`payment_release:${replacement}`]);
      expect(callsTo(rig, SEED.iban.brasserie).length, "no bank call before the release").toBe(1);
    } finally {
      approvals.unregister();
    }
  });

  row("BILL-67", "a replacement for a failed order asks the bill approval guards", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    await failedOrder(rig, marc, ELEC);
    const unregister = refusingGuard([ELEC], "overbilled against its purchase order (test guard)");
    try {
      refused(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [ordersOfBill(rig, ELEC)[0]!] } }), "not_allowed", "retry refused by a guard");
    } finally {
      unregister();
    }
    expect(ordersOfBill(rig, ELEC).length, "no replacement order").toBe(1);
    expect(callsTo(rig, SEED.iban.elecBenelux).length, "no second bank call").toBe(1);
  });
});

describe("bills-pay faults of the 16 Dec read: a run's release and the daily job re-check every bill (BILL-59)", () => {
  row("BILL-59", "a bill held after its run was built is removed from the run at release, and gets no bank call", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const batchId = await runOf(rig, marc, [ELEC, BRASSERIE]);
    rig.sql(`UPDATE bill SET held = true, hold_reason = 'dispute (test)' WHERE id = ${lit(ELEC)}`);
    done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "release with Elec Benelux held");
    expect(callsTo(rig, SEED.iban.elecBenelux).length, "no bank call for the held bill").toBe(0);
    expect(callsTo(rig, SEED.iban.brasserie).length, "control: the other bill is paid").toBe(1);
    const held = ordersOfBill(rig, ELEC)[0]!;
    expect(orderRow(rig, held)[3], "the held bill's order left the run").toBe("");
    expect(orderRow(rig, held)[0], "it was never sent").toBe("draft");
  });

  row("BILL-59", "approvals reset after the run was built: no bank call at release", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const batchId = await runOf(rig, marc, [ELEC]);
    rig.sql(`UPDATE approval SET reset = true WHERE bill_id = ${lit(ELEC)}`);
    done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "release after the approvals were reset");
    expect(rig.seen.length, "no bank call").toBe(0);
  });

  row("BILL-59", "a guard refusing at release time stops the order", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const batchId = await runOf(rig, marc, [ELEC]);
    const unregister = refusingGuard([ELEC], "overbilled (test guard)");
    try {
      done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "release with a refusing guard");
    } finally {
      unregister();
    }
    expect(rig.seen.length, "no bank call").toBe(0);
  });

  row("BILL-59", "a release approved after the bill was held sends nothing; the daily job sends it once released", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
    const approvals = fakeApprovals("pending");
    try {
      const batchId = await runOf(rig, marc, [BRASSERIE]);
      done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "the order waits for its release");
      const orderId = ordersOfBill(rig, BRASSERIE)[0]!;
      rig.sql(`UPDATE bill SET held = true WHERE id = ${lit(BRASSERIE)}`);
      await decide(rig, orderId, "approved");
      expect(rig.seen.length, "no bank call for the held bill").toBe(0);
      expect(orderRow(rig, orderId).slice(0, 2), "released, waiting as prepared").toEqual(["prepared", "released"]);
      rig.sql(`UPDATE bill SET held = false WHERE id = ${lit(BRASSERIE)}`);
      await runAreaJobs(rig, "bills-pay", TODAY);
      expect(rig.seen.map((c) => c.idempotencyKey), "control: once released, the job sends it").toEqual([orderId]);
    } finally {
      approvals.unregister();
    }
  });

  row("BILL-59", "the daily job sends no later-dated order of a bill held meanwhile; it goes once released", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const batchId = await runOf(rig, marc, [ELEC]);
    done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: "2026-11-20" } }), "releasePaymentRun", "released for 20 Nov");
    const orderId = ordersOfBill(rig, ELEC)[0]!;
    rig.sql(`UPDATE supplier SET status = 'on_hold' WHERE id = ${lit(SEED.supplier.elec)}`);
    await runAreaJobs(rig, "bills-pay", "2026-11-20");
    expect(rig.seen.length, "no bank call while the supplier is on hold").toBe(0);
    expect(orderRow(rig, orderId)[0], "the order still waits").toBe("prepared");
    rig.sql(`UPDATE supplier SET status = 'active' WHERE id = ${lit(SEED.supplier.elec)}`);
    await runAreaJobs(rig, "bills-pay", "2026-11-21");
    expect(rig.seen.map((c) => c.idempotencyKey), "control: once released, the job sends it").toEqual([orderId]);
  });
});

describe("bills-pay faults of the 16 Dec read: paid outside tramp, and the bank's answer kept apart from its record", () => {
  row("BILL-58", "marking a bill paid outside tramp before every approval answers not_allowed (bill-pay.md:445)", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    refused(await call(rig, marc, "markPaidElsewhere", { params: { billId: SEED.bill.delvaux }, body: { how: "cash", date: "2026-11-16" } }), "not_allowed", "Delvaux at step 1");
    expect(stageOf(rig, SEED.bill.delvaux), "Delvaux still waits for its approvals").toBe("to_approve");
    done(await call(rig, marc, "markPaidElsewhere", { params: { billId: ELEC }, body: { how: "cash", date: "2026-11-16" } }), "markPaidElsewhere", "control: an approved bill");
    expect(stageOf(rig, ELEC), "control: marked paid").toBe("paid");
    done(await call(rig, marc, "markUnpaid", { params: { billId: ELEC } }), "markUnpaid", "control: undo the mark");
    expect(stageOf(rig, ELEC), "control: back to pay").toBe("to_pay");
  });

  row("BILL-54", "a store failing after the bank answered a run's order: not 'no answer', and the order is never cancelled", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const batchId = await runOf(rig, marc, [ELEC]);
    const orderId = ordersOfBill(rig, ELEC)[0]!;
    rig.bank.afterAnswer = () => rig.sql("ALTER TABLE payment_order ADD CONSTRAINT zz_test_after_answer CHECK (state <> 'handed_to_bank_app') NOT VALID");
    refused(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "internal", "the bank answered, tramp could not record it");
    rig.bank.afterAnswer = null;
    rig.sql("ALTER TABLE payment_order DROP CONSTRAINT zz_test_after_answer");
    expect(orderRow(rig, orderId)[2], "the order is marked as possibly at the bank").toBe("no_answer");
    refused(await call(rig, marc, "cancelPaymentOrder", { params: { orderId } }), "conflict", "cancel of an order the bank has");
    done(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [orderId] } }), "retryPaymentOrders", "control: the retry records the bank's answer");
    expect(rig.seen.map((c) => c.idempotencyKey), "the retry sent the same id; the bank replays it").toEqual([orderId, orderId]);
    expect(orderRow(rig, orderId)[0], "control: now recorded with the bank").toBe("handed_to_bank_app");
  });

  row("BILL-67", "a store failing after the bank answered a retry: not 'no answer', and the order is never cancelled", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    rig.bank.mode = "silent";
    const batchId = await runOf(rig, marc, [ELEC]);
    refused(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "upstream_down", "a silent bank");
    const orderId = ordersOfBill(rig, ELEC)[0]!;
    rig.bank.mode = "answer";
    rig.bank.afterAnswer = () => rig.sql("ALTER TABLE payment_order ADD CONSTRAINT zz_test_after_answer CHECK (state <> 'handed_to_bank_app') NOT VALID");
    refused(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [orderId] } }), "internal", "the bank answered the retry, tramp could not record it");
    rig.bank.afterAnswer = null;
    rig.sql("ALTER TABLE payment_order DROP CONSTRAINT zz_test_after_answer");
    refused(await call(rig, marc, "cancelPaymentOrder", { params: { orderId } }), "conflict", "cancel of an order the bank has");
    expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(ELEC)}`), "one order for the bill").toBe(1);
  });
});

describe("bills-pay fault of ENT-HR-04: the paying account is the one of the bill's currency", () => {
  const CHF_IBAN = "CH00 0000 0000 0000 0001 1";
  const EUR_IBAN = "BE00 0000 0000 0602";
  row("ENT-HR-04", "a euro bill leaves from the entity's euro paying account, never its franc account; none for the currency is refused", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    rig.sql(
      `UPDATE entity SET bank_accounts = jsonb_build_array(jsonb_build_object('iban', '${CHF_IBAN}', 'bank', 'kbc', 'label', 'CHF account')) || bank_accounts,
         paying_accounts = jsonb_build_object('CHF', '${CHF_IBAN}', 'EUR', '${EUR_IBAN}') WHERE id = ${lit(SEED.aurore)}`,
    );
    done(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "createPaymentOrder", "Pay Elec Benelux in euros");
    expect(rig.sql(`SELECT from_iban FROM payment_order WHERE bill_id = ${lit(ELEC)}`).map((r) => r[0]), "the euro payment leaves from the euro account").toEqual([EUR_IBAN]);
    const batchId = await runOf(rig, marc, [BRASSERIE]);
    expect(rig.sql(`SELECT paying_account FROM payment_batch WHERE id = ${lit(batchId)}`)[0]?.[0], "a run pays from the euro account too").toBe(EUR_IBAN);
    expect(rig.sql(`SELECT from_iban FROM payment_order WHERE bill_id = ${lit(BRASSERIE)}`).map((r) => r[0]), "the run's order too").toEqual([EUR_IBAN]);

    rig.sql(`UPDATE entity SET paying_accounts = jsonb_build_object('CHF', '${CHF_IBAN}') WHERE id = ${lit(SEED.aurore)}`);
    const before = rig.seen.length;
    // the first euro order is cancelled at the bank (as a person would), so Elec Benelux is payable again
    rig.sql(`UPDATE payment_order SET state = 'cancelled' WHERE bill_id = ${lit(ELEC)}`);
    refused(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "not_allowed", "no euro paying account");
    expect(rig.seen.length, "no bank call").toBe(before);
    expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(ELEC)} AND state <> 'cancelled'`), "no new order").toBe(0);
  });
});
