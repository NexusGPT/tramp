import { afterEach, describe, expect } from "vitest";
import { call, count, done, idOf, lit, refused, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import { publishReleasePolicyRow, row } from "./area.js";
import { decide, fakeApprovals } from "./helpers.js";

/**
 * bill-pay.md section 3, the P1 rows of paying (BILL-51, BILL-53, BILL-54, BILL-61), each asserting its row's
 * "Check that can fail" cell through the real routes on a seeded scratch database. Bills of the seed (17 Nov 2026):
 * Elec Benelux €1,092.18 and Brasserie Lumen €2,493.26, both approved (to_pay), entity Aurore.
 */
const TODAY = "2026-11-17";
const clean = (iban: string) => iban.replace(/\s+/g, "");
let unregister: (() => void) | null = null;
afterEach(() => {
  unregister?.();
  unregister = null;
});

describe("bills-pay: paying (section 3, P1)", () => {
  row("BILL-51", "An order of €2,493.26 with a release step makes no bank call before release", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
    const approvals = fakeApprovals("pending");
    unregister = approvals.unregister;
    const submitted = approvals.submitted;

    const run = await call(rig, marc, "createPaymentRun", { body: { name: "BILL-51 run", billIds: [SEED.bill.brasserie] } });
    done(run, "createPaymentRun", "Marc puts Brasserie Lumen's €2,493.26 in a run");
    const batchId = idOf(run.body, "payment_batch", "createPaymentRun");
    const released = await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } });
    done(released, "releasePaymentRun", "Marc releases the run");
    const orderId = rig.sql(`SELECT id FROM payment_order WHERE bill_id = ${lit(SEED.bill.brasserie)}`)[0]?.[0];
    expect(orderId, "the run wrote the order").toMatch(/^po_/);
    expect(rig.seen.filter((c) => clean(c.toIban) === clean(SEED.iban.brasserie)).length, "no bank call before the release approval").toBe(0);
    expect(submitted, "the order went to the approvals flow as a payment_release").toEqual([`payment_release:${orderId}`]);
    expect(rig.sql(`SELECT state, release_state FROM payment_order WHERE id = ${lit(orderId!)}`)[0], "the order waits for its release").toEqual(["draft", "waiting"]);

    // the approvals part ends the flow approved, in svc-approvals' order (onDecided in the decision's transaction, then
    // onCommitted with the decision key): exactly one bank call; a replayed decision makes no second one
    const first = await decide(rig, orderId!, "approved");
    expect([first.told, first.failedSteps], "the decision is told and its after-commit step succeeds").toEqual(["told", 0]);
    await decide(rig, orderId!, "approved");
    expect(rig.sql(`SELECT state, release_state FROM payment_order WHERE id = ${lit(orderId!)}`)[0], "control: the order is released and with the bank").toEqual(["handed_to_bank_app", "released"]);
    expect(rig.seen.filter((c) => clean(c.toIban) === clean(SEED.iban.brasserie)).map((c) => c.amount.cents), "control: one bank call after the release, for €2,493.26").toEqual([249326]);
  });


  row("BILL-53", "A date before today answers invalid", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const run = await call(rig, marc, "createPaymentRun", { body: { name: "BILL-53 run", billIds: [SEED.bill.elec] } });
    done(run, "createPaymentRun", "Marc puts Elec Benelux in a run");
    const batchId = idOf(run.body, "payment_batch", "createPaymentRun");
    refused(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: "2026-11-16" } }), "invalid", "release dated the day before today");
    expect(rig.seen.length, "no bank call for the refused date").toBe(0);
    expect(rig.sql(`SELECT state FROM payment_batch WHERE id = ${lit(batchId)}`)[0]?.[0], "the run stays open").toBe("open");

    done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: "2026-11-20" } }), "releasePaymentRun", "control: a later date is taken");
    expect(rig.sql(`SELECT state, to_char(requested_date, 'YYYY-MM-DD') FROM payment_order WHERE batch_id = ${lit(batchId)}`)[0], "the order waits for 20 Nov").toEqual(["prepared", "2026-11-20"]);
    expect(rig.seen.length, "a later date makes no bank call today").toBe(0);
  });

  row("BILL-54", 'A run of 2 orders shows 2 orders "handed to bank app"', ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const run = await call(rig, marc, "createPaymentRun", { body: { name: "BILL-54 run", billIds: [SEED.bill.elec, SEED.bill.brasserie] } });
    done(run, "createPaymentRun", "Marc groups Elec Benelux and Brasserie Lumen in one run");
    const batchId = idOf(run.body, "payment_batch", "createPaymentRun");
    const released = await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } });
    done(released, "releasePaymentRun", "Marc releases the run");
    const states = (released.body as { orders: Array<{ order: { state: string } }> }).orders.map((o) => o.order.state);
    expect(states, "the answer shows 2 orders handed to the bank app").toEqual(["handed_to_bank_app", "handed_to_bank_app"]);
    expect(count(rig, `SELECT count(*) FROM payment_order WHERE batch_id = ${lit(batchId)} AND state = 'handed_to_bank_app'`), "2 orders handed to the bank app in the store").toBe(2);
    expect(rig.seen.map((c) => c.amount.cents).sort(), "one bank call per order, each its bill's amount").toEqual([109218, 249326]);
  });

  row("BILL-61", 'An Instant order shows "Instant" on the Pay screen and in the bank call', ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const pay = async (billId: string, instant: boolean | undefined) => {
      const run = await call(rig, marc, "createPaymentRun", { body: { name: `BILL-61 ${billId}`, billIds: [billId] } });
      done(run, "createPaymentRun", `a run of ${billId}`);
      const batchId = idOf(run.body, "payment_batch", "createPaymentRun");
      const released = await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY, ...(instant === undefined ? {} : { instant }) } });
      done(released, "releasePaymentRun", `release of ${billId}`);
      return (released.body as { orders: Array<{ order: { instant: boolean } }> }).orders[0]!.order.instant;
    };
    expect(await pay(SEED.bill.elec, true), "the Pay screen's order says Instant").toBe(true);
    expect(rig.seen.find((c) => clean(c.toIban) === clean(SEED.iban.elecBenelux))?.instant, "the bank call says Instant").toBe(true);
    expect(await pay(SEED.bill.brasserie, undefined), "control: standard SEPA is the default").toBe(false);
    expect(rig.seen.find((c) => clean(c.toIban) === clean(SEED.iban.brasserie))?.instant, "control: the standard bank call is not Instant").toBe(false);
  });
});

describe("bills-pay: money guards beside the rows (section 9 class: paid twice, paid without release)", () => {
  row("BILL-54", "a run's order goes to the bank only through its release: Pay and retry refuse it before", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const run = await call(rig, marc, "createPaymentRun", { body: { name: "guard run", billIds: [SEED.bill.elec] } });
    done(run, "createPaymentRun", "Elec Benelux waits in an unreleased run");
    const orderId = rig.sql(`SELECT id FROM payment_order WHERE bill_id = ${lit(SEED.bill.elec)}`)[0]![0]!;
    refused(await call(rig, marc, "createPaymentOrder", { params: { billId: SEED.bill.elec }, body: {} }), "conflict", "Pay on a bill whose order waits in a run");
    refused(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [orderId] } }), "conflict", "retry of the run's never-sent order");
    expect(rig.seen.length, "no bank call before the run's release").toBe(0);
    const batchId = idOf(run.body, "payment_batch", "createPaymentRun");
    done(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "releasePaymentRun", "control: the release");
    expect(rig.seen.map((c) => c.idempotencyKey), "control: one call, the run's order").toEqual([orderId]);
  });

  row("BILL-54", "an order the bank did not answer is never cancelled, and a retry sends the same id", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const answering = rig.ports.bank.createPayment;
    rig.ports.bank.createPayment = async () => {
      throw new Error("the bank did not answer (test)");
    };
    const run = await call(rig, marc, "createPaymentRun", { body: { name: "no answer run", billIds: [SEED.bill.elec] } });
    done(run, "createPaymentRun", "a run of Elec Benelux");
    const batchId = idOf(run.body, "payment_batch", "createPaymentRun");
    refused(await call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }), "upstream_down", "the release meets a silent bank");
    const orderId = rig.sql(`SELECT id FROM payment_order WHERE batch_id = ${lit(batchId)}`)[0]![0]!;
    refused(await call(rig, marc, "cancelPaymentOrder", { params: { orderId } }), "conflict", "cancel of an order that may be at the bank");
    rig.ports.bank.createPayment = answering;
    done(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [orderId] } }), "retryPaymentOrders", "control: the retry once the bank answers");
    expect(rig.seen.map((c) => c.idempotencyKey), "control: the retry sends the same order id, no new order").toEqual([orderId]);
    expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(SEED.bill.elec)}`), "still one order for the bill").toBe(1);
  });
});
