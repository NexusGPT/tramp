import { describe, expect } from "vitest";
import { call, done, idOf, lit, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { AreaRig } from "./area.js";
import { publishReleasePolicyRow, row } from "./area.js";
import { runDueSteps } from "../../../src/areas/approvals/usecases/after-commit.js";
import { DECIDED_AT, fakeApprovals, orderRow, ordersOfBill, serviceDb, TODAY } from "./helpers.js";

/**
 * The lead's follow-up round (after the money-path read of the wiring round): a request that holds a connection of
 * the service's pool must not borrow a second one while it holds it. Pay, building a run and releasing it each hold
 * one; with the pool's ten connections held by ten such requests, a second borrow waits for ever and the service
 * hangs. Each test sends ten requests at the same moment on the service's pool of ten.
 */
const BRASSERIE = SEED.bill.brasserie;
const TEN = Array.from({ length: 10 }, (_, i) => i + 1);

/** Ten copies of Brasserie Lumen's approved €2,493.26 bill, each with its approvals: ten bills ready to pay. */
function tenBills(rig: AreaRig): string[] {
  rig.sql(
    `INSERT INTO bill SELECT (jsonb_populate_record(NULL::bill, to_jsonb(b) || jsonb_build_object('id', 'bill_onecon' || lpad(n::text, 2, '0'), 'number', b.number || '-' || n))).*
       FROM bill b, generate_series(1, 10) n WHERE b.id = ${lit(BRASSERIE)};
     INSERT INTO approval SELECT (jsonb_populate_record(NULL::approval, to_jsonb(a) || jsonb_build_object('id', 'apr_' || substr(md5(a.id || n::text), 1, 24), 'bill_id', 'bill_onecon' || lpad(n::text, 2, '0')))).*
       FROM approval a, generate_series(1, 10) n WHERE a.bill_id = ${lit(BRASSERIE)};`,
  );
  return TEN.map((n) => `bill_onecon${String(n).padStart(2, "0")}`);
}

/** `work`, or a failure after `ms` when the pool is exhausted (the service's connections are ended so the rig can close). */
async function atOnce<T>(rig: AreaRig, what: string, work: () => Promise<T>, ms = 60_000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const stuck = new Promise<"stuck">((resolve) => (timer = setTimeout(() => resolve("stuck"), ms)));
  const out = await Promise.race([work(), stuck]);
  clearTimeout(timer);
  if (out === "stuck") {
    rig.sql(`SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()`);
    expect.fail(`${what} still wait after ${ms / 1000} s: the service's pool is exhausted`);
  }
  return out as T;
}

function poolOfTen(): void {
  const max = (serviceDb().pool as unknown as { options: { max?: number } }).options.max ?? 10;
  expect(max, "control: the service's pool holds ten connections").toBe(10);
}

describe("bills-pay: one connection per request (the lead's follow-up round)", () => {
  row("BILL-pool", "ten Pays at once on the service's pool of ten all reach the bank", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const bills = tenBills(rig);
    poolOfTen();
    rig.bank.delayMs = 200; // each Pay holds its connection across the bank call: the ten overlap
    const answers = await atOnce(rig, "ten Pays at once", () => Promise.all(bills.map((billId) => call(rig, marc, "createPaymentOrder", { params: { billId }, body: {} }))));
    answers.forEach((a, i) => done(a, "createPaymentOrder", `Pay ${i + 1} of 10`));
    expect(bills.map((b) => orderRow(rig, ordersOfBill(rig, b)[0]!)[0]), "ten orders with the bank").toEqual(TEN.map(() => "handed_to_bank_app"));
    expect(rig.seen.length, "ten bank calls").toBe(10);
  });

  row("BILL-pool", "ten runs built at once, then released at once, on the service's pool of ten", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const bills = tenBills(rig);
    poolOfTen();
    const built = await atOnce(rig, "ten runs built at once", () => Promise.all(bills.map((b, i) => call(rig, marc, "createPaymentRun", { body: { name: `run ${i + 1}`, billIds: [b] } }))));
    const runs = built.map((a, i) => (done(a, "createPaymentRun", `run ${i + 1} of 10`), idOf(a.body, "payment_batch", "createPaymentRun")));
    rig.bank.delayMs = 200;
    const released = await atOnce(rig, "ten runs released at once", () => Promise.all(runs.map((batchId) => call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: TODAY } }))));
    released.forEach((a, i) => done(a, "releasePaymentRun", `release ${i + 1} of 10`));
    expect(rig.seen.length, "ten bank calls").toBe(10);
  });

  row("BILL-pool", "ten Pays at once under a release policy the approvals part approves at once, on the service's pool of ten", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    publishReleasePolicyRow(rig, { organisationId: SEED.org, entityId: SEED.aurore, personId: marc.personId });
    const bills = tenBills(rig);
    poolOfTen();
    // the stand-in does what svc-approvals' submit does for a flow approved at once: the decision in a transaction of
    // its own, then the after-commit step that sends the order, both on the service's pool. svc-approvals' runner holds
    // a connection while the step runs, so with ten at once a step may find the pool full: it fails, and the order is
    // sent by svc-approvals' job; the Pay that made it is answered, never left hanging, never told the bank is silent
    const approvals = fakeApprovals("approved");
    try {
      const answers = await atOnce(rig, "ten Pays at once under a release policy", () => Promise.all(bills.map((billId) => call(rig, marc, "createPaymentOrder", { params: { billId }, body: {} }))));
      answers.forEach((a, i) => done(a, "createPaymentOrder", `Pay ${i + 1} of 10`));
      const kinds = answers.map((a) => (a.body as { handOff: { kind: string } }).handOff.kind);
      expect(kinds.filter((k) => k !== "bank_link" && k !== "waiting_release"), "each Pay: with the bank, or approved and waiting to be sent").toEqual([]);
      expect(approvals.submitted.length, "ten releases submitted").toBe(10);
      await runDueSteps(serviceDb(), DECIDED_AT); // svc-approvals' job: a step that found the pool full runs again
      expect(bills.map((b) => orderRow(rig, ordersOfBill(rig, b)[0]!).slice(0, 2)), "ten released orders with the bank").toEqual(TEN.map(() => ["handed_to_bank_app", "released"]));
      expect(rig.seen.length, "ten bank calls").toBe(10);
    } finally {
      approvals.unregister();
    }
  });
});
