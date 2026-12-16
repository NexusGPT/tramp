import { describe, expect, it } from "vitest";
import { call, done, lit, money, refused, runAreaJobs, SEED, signInCamille, signInMarc } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { AreaRig } from "./area.js";
import { publishReleasePolicyRow, row, startAreaRig } from "./area.js";
import { decide, fakeApprovals, orderRow, ordersOfBill, releaseSubject, runOf, TODAY } from "./helpers.js";

/**
 * Round 4 of the independent read (plan-v2/review-svc-bills-pay-tests-3.md) and the lead's rulings of 16 Dec:
 * the series rule's two conditions each alone; a foreign bill's parts, runs and missing rate; a copy-details order
 * counts as live (it is handed to the person to pay in their bank app); the release on the service's one pool;
 * svc-approvals' after-commit step (onCommitted) releasing the order.
 */
const ELEC = SEED.bill.elec;

/**
 * Elec Benelux's bill made a $1,200.00 bill. With a rate: dated 10 Nov, the test's rate of 9 Nov. Without: dated
 * 20 Dec 2026, where no rate lies in the 7 days before (the seed's USD rates are of 2 and 3 Nov).
 */
function usdBill(rig: AreaRig, withRate: boolean): void {
  rig.sql(`UPDATE bill SET total_currency = 'USD', total_cents = 120000, vat_cents = NULL, vat_currency = NULL, issued_on = '${withRate ? "2026-11-10" : "2026-12-20"}' WHERE id = ${lit(ELEC)}`);
  if (withRate) {
    rig.sql(
      `INSERT INTO fx_rate (id, currency, rate_date, per_euro_micros, per_euro_currency, per_euro_per, source, read_at)
       VALUES ('fxr_testusd0001', 'USD', '2026-11-09', 1050000, 'USD', 'euro', 'ecb', '2026-11-09T16:00:00+01:00')`,
    );
  }
}

function seriesRow(rig: AreaRig, author: string, extra: Record<string, unknown> = {}): void {
  const template = {
    entityId: SEED.aurore, supplierId: SEED.supplier.elec, total: { cents: 109218, currency: "EUR" }, iban: SEED.iban.elecBenelux,
    number: "OUT-88", endsDetail: { after: 6 }, day: 27, approveNextBill: false, made: 0, ...extra,
  };
  rig.sql(
    `INSERT INTO bill_series (id, organisation_id, template, frequency, ends, approve_each, next_payment_date, created_by, active)
     VALUES ('rbs_testseries02', ${lit(SEED.org)}, '${JSON.stringify(template)}'::jsonb, 'monthly_on_day', 'after_count', false, '2026-11-27', ${lit(author)}, true)`,
  );
}
const seriesStages = (rig: AreaRig) => rig.sql("SELECT stage FROM bill WHERE series_id = 'rbs_testseries02' ORDER BY series_index").map((r) => r[0]);

describe("bills-pay round 4: the series rule's two conditions, each alone", () => {
  row("BILL-58", "bill 2 is not approved alone while bill 1 still waits for its approvals", ["v2-bills-pay"], async (rig) => {
    const camille = await signInCamille(rig);
    seriesRow(rig, camille.personId);
    await runAreaJobs(rig, "bills-pay", "2026-11-17");
    await runAreaJobs(rig, "bills-pay", "2026-12-17");
    expect(seriesStages(rig), "bill 1 never approved: bill 2 waits too, although equal").toEqual(["to_approve", "to_approve"]);
  });

  row("BILL-58", "a later bill whose total changed is not approved alone, even with bill 1 approved", ["v2-bills-pay"], async (rig) => {
    const camille = await signInCamille(rig);
    const marc = await signInMarc(rig);
    seriesRow(rig, camille.personId);
    await runAreaJobs(rig, "bills-pay", "2026-11-17");
    const first = rig.sql("SELECT id FROM bill WHERE series_id = 'rbs_testseries02'")[0]![0]!;
    rig.sql(
      `INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, at) VALUES ('apr_testseries02', ${lit(SEED.aurore)}, ${lit(first)}, ${lit(marc.personId)}, 1, 'approved', '2026-11-18T09:00:00+01:00');
       UPDATE bill SET stage = 'to_pay' WHERE id = ${lit(first)};
       UPDATE bill_series SET template = template || jsonb_build_object('total', jsonb_build_object('cents', 120000, 'currency', 'EUR')) WHERE id = 'rbs_testseries02'`,
    );
    await runAreaJobs(rig, "bills-pay", "2026-12-17");
    expect(seriesStages(rig), "a new total (no approveNextBill asked): bill 2 waits at step 1").toEqual(["to_pay", "to_approve"]);
  });
});

describe("bills-pay round 4: a foreign bill's parts, runs and missing rate", () => {
  row("BILL-currency", "a part in euros on a dollar bill is refused; nothing is written", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    usdBill(rig, true);
    refused(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: { parts: [{ amount: money(120000), date: TODAY }] } }), "invalid", "€1,200.00 on a $1,200.00 bill");
    expect(ordersOfBill(rig, ELEC).length, "no order").toBe(0);
    expect(rig.seen.length, "no bank call").toBe(0);
  });

  row("BILL-currency", "a run's order of a dollar bill is written in dollars and gets no euro bank call", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    usdBill(rig, true);
    const batchId = await runOf(rig, marc, [ELEC]);
    expect(rig.sql(`SELECT amount_cents, amount_currency FROM payment_order WHERE bill_id = ${lit(ELEC)}`), "the run's order is in USD").toEqual([["120000", "USD"]]);
    done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "release the run");
    expect(rig.seen.length, "no euro call to the bank").toBe(0);
  });

  row("BILL-currency", "with no ECB rate known, Pay's euroValue is null, never a guessed figure", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    usdBill(rig, false);
    const paid = await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} });
    done(paid, "createPaymentOrder", "Pay the dollar bill with no rate stored");
    expect((paid.body as { euroValue?: unknown }).euroValue, "no euro figure").toBeNull();
    expect((paid.body as { paymentOrder: { amount: unknown } }).paymentOrder.amount, "the order keeps its dollars").toEqual({ cents: 120000, currency: "USD" });
  });
});

describe("bills-pay round 4: a copy-details order counts as live (the lead's ruling)", () => {
  row("BILL-62", "a dollar bill handed out as copy details gets no second order until a person cancels the first", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    usdBill(rig, true);
    done(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "createPaymentOrder", "Pay: the details to copy");
    const first = ordersOfBill(rig, ELEC)[0]!;
    expect(orderRow(rig, first).slice(0, 3), "handed to the person to pay in their bank app, marked copy details").toEqual(["handed_to_bank_app", "not_needed", "copy_details"]);
    refused(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "conflict", "a second Pay of the same dollar bill");
    refused(await call(rig, marc, "createPaymentRun", { body: { name: "again", billIds: [ELEC] } }), "conflict", "a run of the same dollar bill");
    expect(ordersOfBill(rig, ELEC).length, "still one order").toBe(1);
    done(await call(rig, marc, "cancelPaymentOrder", { params: { orderId: first } }), "cancelPaymentOrder", "a person cancels the copy-details order");
    done(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "createPaymentOrder", "control: payable again once cancelled");
    expect(ordersOfBill(rig, ELEC).length, "control: a new order").toBe(2);
  });
});

describe("bills-pay round 4: the release on the service's pool, and svc-approvals' after-commit step", () => {
  it("BILL-51: the release writes on the service's one pool, which closes with the service", { timeout: RIG_TIMEOUT_MS + TEST_TIMEOUT_MS }, async () => {
    const wiring = (await import("../../../src/areas/bills-pay/wiring.js")) as { releaseDatabaseOf?: () => { pool: unknown } | null };
    expect(typeof wiring.releaseDatabaseOf, "the wiring names the database the release writes on").toBe("function");
    const rig = await startAreaRig("bill51pool");
    const db = wiring.releaseDatabaseOf!();
    await rig.close();
    expect(db, "the release has the service's database").not.toBeNull();
    expect((db!.pool as { ended?: boolean }).ended, "closed with the service: no pool of its own left open").toBe(true);
  });

  row("BILL-51", "onCommitted (after the decision's commit) sends the released order: one bank call, deduped on the decision key", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
    const approvals = fakeApprovals("pending");
    try {
      const batchId = await runOf(rig, marc, [SEED.bill.brasserie]);
      done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "the order waits for its release");
      const orderId = ordersOfBill(rig, SEED.bill.brasserie)[0]!;
      // the decision commits (onDecided), then its after-commit step runs; the same step again with the same decision
      // key (svc-approvals' job after a lost "done" row) makes no second call
      const decided = await decide(rig, orderId, "approved");
      expect([decided.told, decided.failedSteps], "told; the step succeeds").toEqual(["told", 0]);
      const key = rig.sql(`SELECT id FROM event_log WHERE action = 'approvals.after_commit_due' AND detail->>'subjectId' = ${lit(orderId)}`)[0]![0]!;
      await releaseSubject().onCommitted({ subjectId: orderId, flowState: "approved", round: 1, decisionKey: key });
      expect(rig.seen.map((c) => c.idempotencyKey), "one bank call, its key the order id (never the decision key)").toEqual([orderId]);
    } finally {
      approvals.unregister();
    }
  });
});

describe("bills-pay round 4: once copy details are shown, the order is live whatever caused them (the lead's ruling)", () => {
  row("BILL-62", "a euro order the bank refuses is handed to the person as copy details: live, no second order until a person cancels it", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    rig.bank.mode = "refuse";
    const paid = await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} });
    done(paid, "createPaymentOrder", "the bank refuses: the details to copy");
    expect((paid.body as { handOff: { kind: string } }).handOff.kind, "the details to copy").toBe("copy_details");
    const first = ordersOfBill(rig, ELEC)[0]!;
    expect(orderRow(rig, first).slice(0, 3), "handed to the person, marked copy details, never refused_by_bank").toEqual(["handed_to_bank_app", "not_needed", "copy_details"]);
    rig.bank.mode = "answer";
    refused(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "conflict", "a second Pay while the person holds the details");
    refused(await call(rig, marc, "createPaymentRun", { body: { name: "again", billIds: [ELEC] } }), "conflict", "a run of the same bill");
    refused(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [first] } }), "conflict", "no retry of a live order");
    done(await call(rig, marc, "cancelPaymentOrder", { params: { orderId: first } }), "cancelPaymentOrder", "a person cancels it");
    done(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "createPaymentOrder", "control: payable again once cancelled");
    expect(rig.seen.length, "two bank calls in all: the refused one and the new one").toBe(2);
  });
});
