import { describe, expect } from "vitest";
import { openDatabase } from "../../../src/core/index.js";
import { registerBillApprovalGuard } from "../../../src/ports/index.js";
import { call, count, done, idOf, lit, money, refused, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import { callsTo, publishReleasePolicyRow, row } from "./area.js";
import { failedOrder, fakeApprovals, orderRow, ordersOfBill, runOf } from "./helpers.js";

/**
 * Round 3 of the independent read (plan-v2/review-svc-bills-pay-tests-2.md): (the release decision that rolls back is
 * in after-commit.spec.ts) where the guards run, Pay with a release policy (M20), the supplier statuses
 * pending and inactive, an approvals submit that answers at once, and a replacement order's amount check.
 */
const ELEC = SEED.bill.elec;
const BRASSERIE = SEED.bill.brasserie;

describe("bills-pay round 3: where the guards run, and Pay's release step", () => {
  row("BILL-41", "the guards run inside Pay's and a run's transaction, on the locked bill, before any order is written", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const probe = openDatabase(rig.env, () => undefined)!;
    const seen: string[] = [];
    const off = registerBillApprovalGuard(async (i) => {
      const orders = (await i.db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_order WHERE bill_id = $1", [i.billId])).rows[0]?.n;
      const mine = await i.db.query("SELECT 1 FROM bill WHERE id = $1 FOR UPDATE NOWAIT", [i.billId]).then(() => "the lock is mine", () => "the lock is not mine");
      const other = await probe.pool.query("SELECT 1 FROM bill WHERE id = $1 FOR UPDATE NOWAIT", [i.billId]).then(() => "free elsewhere", () => "locked elsewhere");
      seen.push(`${i.billId} orders=${orders} ${mine} ${other}`);
      return null;
    });
    try {
      done(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "createPaymentOrder", "Pay Elec Benelux");
      await runOf(rig, marc, [BRASSERIE]);
    } finally {
      off();
      await probe.close();
    }
    expect(seen, "asked inside the transaction that holds the bill's lock, before any order").toEqual([
      `${ELEC} orders=0 the lock is mine locked elsewhere`,
      `${BRASSERIE} orders=0 the lock is mine locked elsewhere`,
    ]);
  });

  row("BILL-51", "Pay with a release policy on makes no bank call: the order waits for its release (M20)", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
    const approvals = fakeApprovals("pending");
    try {
      const paid = await call(rig, marc, "createPaymentOrder", { params: { billId: BRASSERIE }, body: {} });
      done(paid, "createPaymentOrder", "Pay Brasserie Lumen");
      expect((paid.body as { handOff: { kind: string } }).handOff.kind, "the answer says it waits for its release").toBe("waiting_release");
      const orderId = ordersOfBill(rig, BRASSERIE)[0]!;
      expect(orderRow(rig, orderId).slice(0, 2), "the order waits").toEqual(["draft", "waiting"]);
      expect(approvals.submitted, "it went to the approvals flow").toEqual([`payment_release:${orderId}`]);
      expect(rig.seen.length, "no bank call").toBe(0);
    } finally {
      approvals.unregister();
    }
  });

  row("BILL-51", "an approvals submit that answers at once: approved goes to the bank, rejected cancels and sends nothing", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
    let approvals = fakeApprovals("approved");
    try {
      done(await call(rig, marc, "createPaymentOrder", { params: { billId: BRASSERIE }, body: {} }), "createPaymentOrder", "approved at once");
      expect(orderRow(rig, ordersOfBill(rig, BRASSERIE)[0]!).slice(0, 2), "released and with the bank").toEqual(["handed_to_bank_app", "released"]);
      expect(callsTo(rig, SEED.iban.brasserie).length, "one bank call").toBe(1);
    } finally {
      approvals.unregister();
    }
    approvals = fakeApprovals("rejected");
    try {
      refused(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "not_allowed", "refused at once");
      expect(orderRow(rig, ordersOfBill(rig, ELEC)[0]!)[0], "the order is cancelled").toBe("cancelled");
      expect(callsTo(rig, SEED.iban.elecBenelux).length, "no bank call").toBe(0);
    } finally {
      approvals.unregister();
    }
  });
});

describe("bills-pay round 3: supplier statuses and a replacement's amount", () => {
  row("SUP-32", "a supplier pending or inactive is not paid (vendors.md section 7: only active or unmanaged)", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    rig.sql(`UPDATE supplier SET status = 'pending' WHERE id = ${lit(SEED.supplier.elec)}; UPDATE supplier SET status = 'inactive' WHERE id = ${lit(SEED.supplier.brasserie)}`);
    const pay = await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} });
    refused(pay, "not_allowed", "Pay a supplier that waits for its approval");
    expect(pay.text, "the answer says why").toContain("waits for its approval");
    refused(await call(rig, marc, "createPaymentRun", { body: { name: "inactive", billIds: [BRASSERIE] } }), "conflict", "a run of an inactive supplier's bill");
    expect(count(rig, "SELECT count(*) FROM payment_order WHERE bill_id IN ('bill_eb5521000', 'bill_bl8802000')"), "no order").toBe(0);
    rig.sql(`UPDATE supplier SET status = 'unmanaged' WHERE id = ${lit(SEED.supplier.elec)}`);
    done(await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} }), "createPaymentOrder", "control: an unmanaged supplier is paid");
  });

  row("BILL-67", "a replacement order is refused when a credit applied after the failure leaves less to pay than the failed order", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    await failedOrder(rig, marc, ELEC); // €1,092.18 failed at the bank
    const credit = await call(rig, marc, "addCredit", { body: { supplierId: SEED.supplier.elec, number: "CN-ELEC-1", amount: money(10000) } });
    done(credit, "addCredit", "a €100.00 credit note of Elec Benelux");
    done(await call(rig, marc, "applyCredit", { params: { creditId: idOf(credit.body, "supplier_credit", "addCredit") }, body: { billId: ELEC, amount: money(10000) } }), "applyCredit", "applied: €992.18 left");
    refused(await call(rig, marc, "retryPaymentOrders", { body: { orderIds: [ordersOfBill(rig, ELEC)[0]!] } }), "conflict", "a €1,092.18 replacement above €992.18 left");
    expect(ordersOfBill(rig, ELEC).length, "no replacement").toBe(1);
    expect(callsTo(rig, SEED.iban.elecBenelux).length, "no second bank call").toBe(1);
  });
});
