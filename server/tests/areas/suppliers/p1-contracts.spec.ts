/**
 * The P1 rows of docs/spec/vendors.md section 3 on contracts: SUP-35, SUP-40, SUP-45, SUP-48. One test per row,
 * named by its id, asserting the row's "Check that can fail" cell. Real service, scratch database migrated to 0004
 * with the demo seed (setup.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerAreaPort } from "../../../src/ports/v2/index.js";
import type { AreaPorts } from "../../../src/ports/v2/index.js";
import { contractReminders } from "../../../src/areas/suppliers/jobs/contract-reminders.js";
import { call, done, idOf, money, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../../high-risk/rig.js";
import { cell, startSupRig } from "./setup.js";
import type { SupRig } from "./setup.js";

let t: SupRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "sup-p1-contracts" });
  marc = await signInMarc(t.rig);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

async function contract(name: string, body: Record<string, unknown>): Promise<string> {
  const a = await call(t.rig, marc, "createContract", { body: { entityId: SEED.aurore, supplierId: SEED.supplier.elec, name, amount: money(480000), startsOn: "2026-02-01", ...body } });
  done(a, "createContract", `create ${name}`);
  return idOf(a.body, "prefix:ctr", "createContract");
}

describe("vendors.md section 3, P1 rows on contracts", () => {
  it("SUP-35 a contract ending 31 Jan 2027 shows 75 days left on 17 Nov 2026", async () => {
    const id = await contract("Planify 2026", { endsOn: "2027-01-31" });
    const a = await call(t.rig, marc, "getContract", { params: { contractId: id } });
    done(a, "getContract", "Marc opens the contract");
    expect((a.body as { contract: { daysLeftLabel: string } }).contract.daysLeftLabel).toBe("75 days left");
  });

  it("SUP-40 the renewed contract shows Renews <the old contract>", async () => {
    const old = await contract("Planify 2026 renewal base", { endsOn: "2027-01-31", autoRenew: true });
    const made = await call(t.rig, marc, "requestRenewal", { params: { contractId: old }, body: {} });
    done(made, "requestRenewal", "Marc requests the renewal");
    const renewed = idOf(made.body, "prefix:ctr", "renewal");
    const a = await call(t.rig, marc, "getContract", { params: { contractId: renewed } });
    expect((a.body as { contract: { renewsLabel: string } }).contract.renewsLabel).toBe(`Renews ${old}`);
  });

  it("SUP-45 a contract whose last date to act is 17 Dec 2026 sends the 30-day notice on 17 Nov 2026", async () => {
    const due = await contract("Reminder due", { endsOn: "2027-01-31", lastDateToAct: "2026-12-17" });
    const notDue = await contract("Reminder not due", { endsOn: "2027-01-31", lastDateToAct: "2026-12-18" });
    const sent: Array<Parameters<AreaPorts["notices"]["send"]>[0]> = [];
    const off = registerAreaPort("notices", { send: async (n) => (sent.push(n), { noticeId: `ntc_sup45test${String(sent.length).padStart(2, "0")}`, created: true }) }, { standIn: true });
    try {
      await contractReminders(t.job, { today: "2026-11-17", now: "2026-11-17T09:00:00+01:00" });
    } finally {
      off();
    }
    const mine = sent.filter((n) => n.subjectId === due);
    expect(mine.length, "one notice per finance lead").toBeGreaterThan(0);
    expect(mine.every((n) => n.facts.days === 30), "the 30-day notice").toBe(true);
    expect(sent.filter((n) => n.subjectId === notDue), "control: a last date of 18 Dec sends none today").toEqual([]);
  });

  it("SUP-48 Planify: €4,000.00 of €4,800.00 paid, 83%", async () => {
    const id = await contract("Planify use", { endsOn: "2027-01-31", billingRhythm: "monthly" });
    const from = cell(t.rig, `SELECT bank_account_iban FROM movement WHERE entity_id = '${SEED.aurore}' ORDER BY id LIMIT 1`);
    for (let m = 2; m <= 11; m++) {
      const mv = `mv_sup48plan${String(m).padStart(2, "0")}`;
      t.rig.sql(`INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, bank_id)
        VALUES ('${mv}', '${SEED.aurore}', '${from}', '2026-${String(m).padStart(2, "0")}-01', 'out', 40000, 'Planify SA', 'sup48-${m}')`);
      done(await call(t.rig, marc, "linksContract", { params: { contractId: id }, body: { subjectType: "movement", subjectId: mv } }), "linksContract", `link ${mv}`);
    }
    const a = await call(t.rig, marc, "getContract", { params: { contractId: id } });
    expect((a.body as { use: { label: string; percent: number } }).use.label).toBe("€4,000.00 of €4,800.00 paid, 83%");
  });
});
