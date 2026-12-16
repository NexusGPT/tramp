/**
 * High-risk row 6 (PRD test plan): a person approving their own bill.
 * (docs/BUILD-PLAN.md "How each risk is proven") In the group, the person who added a bill presses Approve: it
 * must be refused, also for Marc (the finance lead). docs/CONTRACT.md "## Organisation model": in a team the
 * creator never approves; when the only finance lead added a bill at or above the threshold, it waits
 * (blocked_needs_second_finance_lead) and the creator is never let through.
 *
 * Fails first on: the stub service (501 not_built).
 * Fails on the built service if: approve-bill skips the creator rule for one step, for step 2, or for a finance
 * lead; an approval row is written for the refused tap; a bill blocked on its creator reaches to_pay.
 * Positive control: Camille approves the seeded Delvaux bill, which she did not add (200, one approval row).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { CAMILLE, count, expectRefused, expectStatus, fixtureFile, lit, MARC, money, readValues, RIG_TIMEOUT_MS, startRig, TEST_TIMEOUT_MS } from "./rig.js";
import type { Rig, SignedIn } from "./rig.js";

let rig: Rig;
beforeAll(async () => {
  rig = await startRig({
    name: "ownbill",
    seed: true,
    fixtures: {
      "small-bill": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-HR6A", total: money(30000), dueOn: "2026-12-18", iban: "BE62 5100 0754 7060" }),
      "large-bill-camille": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-HR6B", total: money(80000), dueOn: "2026-12-19", iban: "BE62 5100 0754 7060" }),
      "large-bill-marc": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-HR6C", total: money(80000), dueOn: "2026-12-21", iban: "BE62 5100 0754 7060" }),
    },
  });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

interface Bill {
  billId: string;
  stage: string;
  warnings: string[];
  addedBy: { id: string } | null;
  approval: { mode: string; stepsTotal: number; currentStep: number | null; youMayApprove: boolean; whyNotYou: string | null };
}

async function addAndSubmit(who: SignedIn, entityId: string, fixture: string): Promise<Bill> {
  const added = await rig.call("POST", "/v1/bills", { token: who.token, body: { entityId, source: "photo", file: fixtureFile(fixture) } });
  expectStatus(added, 201, `${who.me.person.name} adds ${fixture}`);
  const bill = added.body as Bill;
  expect(bill.addedBy?.id, `${fixture}: addedBy is the person who added it`).toBe(who.personId);
  const submitted = await rig.call("POST", `/v1/bills/${bill.billId}/submit`, { token: who.token });
  expectStatus(submitted, 200, `submit ${fixture}`);
  return submitted.body as Bill;
}

it("HR-06 the person who added a bill cannot approve it, Marc included", { timeout: TEST_TIMEOUT_MS }, async () => {
  const camille = await rig.signIn(CAMILLE);
  const marc = await rig.signIn(MARC);
  const aurore = camille.me.entitiesInScope[0]!.id;
  const approvals = (billId: string) => count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(billId)} AND verdict = 'approved'`);
  const approve = async (who: SignedIn, billId: string) => {
    const b = await rig.call("GET", `/v1/bills/${billId}`, { token: who.token });
    expectStatus(b, 200, "read the bill before approving");
    return rig.call("POST", `/v1/bills/${billId}/approve`, { token: who.token, body: { warningsShown: (b.body as Bill).warnings } });
  };

  // Camille's own bills: one step (€300) and two steps (€800)
  for (const fixture of ["small-bill", "large-bill-camille"]) {
    const bill = await addAndSubmit(camille, aurore, fixture);
    expect.soft(bill.stage, `${fixture}: to approve`).toBe("to_approve");
    const seen = await rig.call("GET", `/v1/bills/${bill.billId}`, { token: camille.token });
    expectStatus(seen, 200, `${fixture}: Camille reads it`);
    expect.soft((seen.body as Bill).approval.youMayApprove, `${fixture}: the screen does not offer Approve to its creator`).toBe(false);
    expect.soft((seen.body as Bill).approval.whyNotYou, `${fixture}: says why`).toBe("you_added_it");
    expectRefused(await approve(camille, bill.billId), ["not_allowed"], `${fixture}: Camille approves her own bill`);
    expect.soft(approvals(bill.billId), `${fixture}: no approval written`).toBe(0);
  }

  // Marc's own bill (€800, two steps), Marc the only finance lead: it waits for a second finance lead from step 1.
  // Nobody approves it, Camille included (APR-018 and the contract example win).
  const mine = await addAndSubmit(marc, aurore, "large-bill-marc");
  expectRefused(await approve(marc, mine.billId), ["not_allowed"], "Marc approves his own bill at step 1");
  expect.soft(approvals(mine.billId), "no approval from Marc at step 1").toBe(0);
  const blocked = await rig.call("GET", `/v1/bills/${mine.billId}`, { token: marc.token });
  expectStatus(blocked, 200, "Marc reads his bill");
  expect.soft((blocked.body as Bill).approval.mode, "the only finance lead added it: it waits for a second finance lead").toBe("blocked_needs_second_finance_lead");
  expect.soft((blocked.body as Bill).approval.youMayApprove, "Approve is not offered to Marc").toBe(false);
  expectRefused(await approve(camille, mine.billId), ["not_allowed"], "Camille's tap on a bill blocked on its creator");
  expectRefused(await approve(marc, mine.billId), ["not_allowed"], "Marc approves his own bill again");
  expect(approvals(mine.billId), "no approval row on a bill blocked on its creator").toBe(0);
  expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(mine.billId)} AND person_id = ${lit(marc.personId)}`), "no approval row of Marc's, of any verdict").toBe(0);
  const after = await rig.call("GET", `/v1/bills/${mine.billId}`, { token: marc.token });
  expect((after.body as Bill).stage, "Marc's bill never reaches to_pay").toBe("to_approve");
  expectRefused(await rig.call("POST", `/v1/bills/${mine.billId}/payment-order`, { token: marc.token, body: {} }), ["not_allowed"], "Marc pays his own unapproved bill");

  // positive control: approving a bill one did not add works
  const list = await rig.call("GET", "/v1/bills?month=2026-12", { token: camille.token });
  expectStatus(list, 200, "control: December bills");
  const delvaux = (list.body as { items: Array<{ billId: string; supplier: { name: string } }> }).items.find((b) => b.supplier.name.startsWith("Delvaux"));
  expect(delvaux, "control: the seeded Delvaux bill").toBeDefined();
  expectStatus(await approve(camille, delvaux!.billId), 200, "control: Camille approves the Delvaux bill she did not add");
  expect(approvals(delvaux!.billId), "control: one approval row").toBe(1);
});
