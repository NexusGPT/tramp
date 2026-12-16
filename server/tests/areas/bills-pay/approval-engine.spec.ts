import { describe, expect, it } from "vitest";
import { jobs as approvalJobs } from "../../../src/areas/approvals/jobs.js";
import { Approver } from "../../../src/areas/approvals/domain/tree.js";
import { addBill, call, count, done, lit, money, objects, person, publishPolicy, readValues, runAreaJobs, SEED, signInCamille, signInMarc, text } from "../../high-risk/v2/payables/kit.js";
import type { AreaRig } from "./area.js";
import { row } from "./area.js";

/**
 * BILL-40, BILL-41, BILL-44 (bill-pay.md section 3). Their mechanism is the approvals engine, built once in the
 * approvals part (bill-pay.md line 146: "BILL-39 to BILL-43, BILL-47 use APR-01, APR-03, APR-09, APR-18, APR-23,
 * APR-36"); these are their bill-side tests, driven through the real routes on a bill. They wait for
 * server/src/routes/v2-approvals.ts and v2-suppliers.ts, and for the engine features they test (TRAMP_HR_V2=red runs
 * them now). The tree is svc-approvals' frozen shape (areas/approvals/domain/tree.ts): a condition rides on its node.
 * On master 16127c85 the engine has no supplier-owner approver (APR-09: the Approver kinds are person, role, manager,
 * budget_owner, group) and no automatic reminder job (its jobs: after-commit, delegations): BILL-40, BILL-41 and
 * BILL-44 wait for those, read from the engine itself so they run the day it has them.
 */
const SUPPLIER_OWNER_BUILT = Approver.safeParse({ kind: "supplier_owner" }).success;
const AUTO_REMINDERS_BUILT = approvalJobs.some((j) => /remind/.test(j.name));

/** A row that also waits for an engine feature (`built`), named in its title while it waits. */
function engineRow(rowId: string, check: string, built: boolean, waitsFor: string, body: (rig: AreaRig) => Promise<void>, opts: Parameters<typeof row>[4]): void {
  if (!built && process.env.TRAMP_HR_V2 !== "red") {
    it.skip(`${rowId}: ${check} (waits for ${waitsFor})`, () => {});
    return;
  }
  row(rowId, check, ["v2-approvals", "v2-suppliers"], body, opts);
}
/** A new Delvaux bill of €412.00, read the same way as HR-BILL-03's: submitted after the policy, so the policy routes it. */
const FIXTURES = { fixtures: { "delvaux-140": readValues({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-140", total: money(41200), dueOn: "2026-12-14", iban: "BE71 0961 2345 6760" }) } };

describe("bills-pay: bill approvals on the engine (section 3, P1)", () => {
  engineRow("BILL-40", 'A bill of supplier Delvaux with "supplier is Delvaux" goes to its supplier owner', SUPPLIER_OWNER_BUILT, "svc-approvals' supplier-owner approver, APR-09", async (rig) => {
    const marc = await signInMarc(rig);
    const camille = await signInCamille(rig);
    done(await call(rig, marc, "bulkSetOwners", { body: { supplierIds: [SEED.supplier.delvaux], mode: "replace", personIds: [camille.personId] } }), "bulkSetOwners", "Camille owns Delvaux");
    const { answer } = await publishPolicy(rig, marc, {
      entityId: SEED.aurore,
      subjectType: "bill",
      steps: [{ node: { kind: "require_approval", mode: "require_any", approvers: [{ kind: "supplier_owner" }], condition: { field: "supplier", operator: "is", value: SEED.supplier.delvaux } } }],
    });
    done(answer, "publishPolicy", "Marc publishes 'supplier is Delvaux → its supplier owner'");
    const DELVAUX = await addBill(rig, marc, SEED.aurore, "delvaux-140");
    const list = await call(rig, camille, "listApprovals", { query: { view: "mine" } });
    done(list, "listApprovals", "Camille's approvals");
    expect(objects(list.body, (o) => JSON.stringify(o).includes(DELVAUX)).length, "the Delvaux bill waits on Camille, its supplier owner").toBeGreaterThan(0);
  }, FIXTURES);

  engineRow("BILL-41", "A supplier with no owner makes the step fall to the finance leads, and the screen says so", SUPPLIER_OWNER_BUILT, "svc-approvals' supplier-owner approver, APR-09", async (rig) => {
    const marc = await signInMarc(rig);
    const { answer } = await publishPolicy(rig, marc, {
      entityId: SEED.aurore,
      subjectType: "bill",
      steps: [{ node: { kind: "require_approval", mode: "require_any", approvers: [{ kind: "supplier_owner" }] } }],
    });
    done(answer, "publishPolicy", "Marc publishes 'the supplier owner approves'");
    const camille = await signInCamille(rig);
    const DELVAUX = await addBill(rig, camille, SEED.aurore, "delvaux-140");
    const list = await call(rig, marc, "listApprovals", { query: { view: "mine" } });
    done(list, "listApprovals", "Marc's approvals (a finance lead)");
    const rowOfBill = objects(list.body, (o) => JSON.stringify(o).includes(DELVAUX))[0];
    expect(rowOfBill, "Delvaux has no owner: the step falls to the finance leads, Marc among them").toBeDefined();
    expect(text(rowOfBill).toLowerCase(), "the screen says the step fell to the finance leads").toMatch(/finance lead|fallback|no owner/);
  }, FIXTURES);

  engineRow("BILL-44", "No reminder is sent on a Saturday", AUTO_REMINDERS_BUILT, "svc-approvals' automatic reminder job", async (rig) => {
    const marc = await signInMarc(rig);
    const paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation");
    const { answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "bill", steps: [{ personIds: [paul.personId] }] });
    done(answer, "publishPolicy", "Paul approves Aurore's bills");
    await addBill(rig, await signInCamille(rig), SEED.aurore, "delvaux-140");
    const reminders = () => count(rig, `SELECT count(*) FROM notice WHERE recipient_person_id = ${lit(paul.personId)} AND kind LIKE '%remind%'`);
    await runAreaJobs(rig, "approvals", "2026-11-21"); // Saturday, 4 days after 17 Nov
    expect(reminders(), "no reminder on Saturday 21 Nov").toBe(0);
    await runAreaJobs(rig, "approvals", "2026-11-23"); // Monday
    expect(reminders(), "control: the reminder comes on Monday 23 Nov").toBeGreaterThan(0);
  }, FIXTURES);
});
