/**
 * The organisation model (docs/BUILD-PLAN.md "How each risk is proven": the "approve alone" rule leaking into a
 * team). In the team company, a bill of €600 added by the member must still need the finance lead. Only the
 * one-person company may approve alone. docs/CONTRACT.md "## Organisation model": lone mode = exactly ONE active
 * person who can approve (an accountant, an invited person who never signed in and a removed person do not
 * count), computed at each call; when a second approver joins, bills already approved stay approved and every
 * bill not yet approved needs the full chain.
 *
 * Both organisations are created through sign-up and invites (the real routes), so the test owns every person.
 * Fails first on: the stub service (501 not_built).
 * Fails on the built service if: lone mode is stored instead of computed; it counts invited, removed or
 * accountant people; a team member's bill is approved or paid without the finance lead; a bill created in lone
 * mode keeps "alone" after a second approver joins.
 * Positive control: in the one-person company the same €600 bill is approved alone (200, to_pay).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { count, expectRefused, expectStatus, fixtureFile, freshEmail, lit, money, readValues, RIG_TIMEOUT_MS, startRig, TEST_TIMEOUT_MS } from "./rig.js";
import type { Rig, SignedIn } from "./rig.js";

const IBAN = "BE62 5100 0754 7060";
let rig: Rig;
beforeAll(async () => {
  const bill = (n: string, cents: number) => readValues({ supplier: "Papeterie Ouest", invoiceNumber: n, total: money(cents), dueOn: "2026-12-22", iban: IBAN });
  rig = await startRig({
    name: "lone",
    seed: false,
    fixtures: {
      "team-600": bill("HR10-T600", 60000),
      "team-300": bill("HR10-T300", 30000),
      "solo-600": bill("HR10-S600", 60000),
      "solo-after-accountant": bill("HR10-S601", 60100),
      "solo-approved-before": bill("HR10-S602", 60200),
      "solo-open-before": bill("HR10-S603", 60300),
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
  approval: { mode: string; stepsTotal: number; youMayApprove: boolean };
}

async function me(who: SignedIn) {
  const a = await rig.call("GET", "/v1/me", { token: who.token });
  expectStatus(a, 200, `me of ${who.me.person.email}`);
  return a.body as { loneMode: boolean };
}
async function addAndSubmit(who: SignedIn, fixture: string): Promise<Bill> {
  const added = await rig.call("POST", "/v1/bills", { token: who.token, body: { entityId: who.me.entitiesInScope[0]!.id, source: "photo", file: fixtureFile(fixture) } });
  expectStatus(added, 201, `add ${fixture}`);
  const s = await rig.call("POST", `/v1/bills/${(added.body as Bill).billId}/submit`, { token: who.token });
  expectStatus(s, 200, `submit ${fixture}`);
  return s.body as Bill;
}
async function getBill(who: SignedIn, billId: string): Promise<Bill> {
  const a = await rig.call("GET", `/v1/bills/${billId}`, { token: who.token });
  expectStatus(a, 200, `read ${billId}`);
  return a.body as Bill;
}
const approve = async (who: SignedIn, billId: string) =>
  rig.call("POST", `/v1/bills/${billId}/approve`, { token: who.token, body: { warningsShown: (await getBill(who, billId)).warnings } });

it("HR-10 approving alone never applies in an organisation with two or more approvers; only the one-person company approves alone", { timeout: TEST_TIMEOUT_MS }, async () => {
  // --- the team company: a finance lead, then a member ---
  const lead = await rig.signUp({ email: freshEmail("lead"), personName: "Lotte Verhaegen", organisationName: "Bureau Verhaegen HR", firstEntityName: "Bureau Verhaegen HR" });
  expect(lead.me.loneMode, "control: a lone finance lead after sign-up").toBe(true);
  const memberEmail = freshEmail("member");
  const invited = await rig.call("POST", "/v1/people", { token: lead.token, body: { name: "Jef Peeters", email: memberEmail, access: { role: "member", scope: { kind: "organisation" } }, jobTitle: null } });
  expectStatus(invited, 201, "invite the member");
  expect.soft((invited.body as { loneMode: boolean }).loneMode, "an invited person who never signed in does not count").toBe(true);
  expect.soft((await me(lead)).loneMode, "still lone before the member signs in").toBe(true);
  const member = await rig.signIn(memberEmail);
  expect(member.me.loneMode, "the member's own view: a team").toBe(false);
  expect((await me(lead)).loneMode, "the lead's view once the member is active: a team").toBe(false);

  const big = await addAndSubmit(member, "team-600");
  expect.soft(big.approval.mode, "€600 added by the member: two steps, never alone").toBe("two_steps");
  expect.soft(big.approval.stepsTotal, "two steps").toBe(2);
  expectRefused(await approve(member, big.billId), ["not_allowed"], "the member approves the €600 bill alone");
  expectRefused(await rig.call("POST", `/v1/bills/${big.billId}/payment-order`, { token: member.token, body: {} }), ["not_allowed"], "the member pays it");
  expect((await getBill(member, big.billId)).stage, "the €600 bill still waits").toBe("to_approve");
  expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(big.billId)} AND verdict = 'approved'`), "no approval written").toBe(0);
  expect((await getBill(lead, big.billId)).approval.youMayApprove, "the finance lead is the one it needs").toBe(true);
  const small = await addAndSubmit(member, "team-300");
  expect.soft(small.approval.mode, "€300 in a team: one step, not alone").toBe("one_step");
  expectRefused(await approve(member, small.billId), ["not_allowed"], "the member approves the €300 bill they added");
  expect(count(rig, "SELECT count(*) FROM payment_order"), "nothing paid in the team").toBe(0);

  // removing the member makes the lead lone again (removed people do not count)
  const removed = await rig.call("DELETE", `/v1/people/${member.personId}`, { token: lead.token });
  expectStatus(removed, 200, "remove the member");
  expect.soft((removed.body as { loneMode: boolean }).loneMode, "lone again once the member is removed").toBe(true);

  // --- the one-person company: approving alone is right here ---
  const solo = await rig.signUp({ email: freshEmail("solo"), personName: "Inès Martin", organisationName: "Atelier Martin HR", firstEntityName: "Atelier Martin HR" });
  expect(solo.me.loneMode, "control: one person is lone").toBe(true);
  const own = await addAndSubmit(solo, "solo-600");
  expect(own.approval.mode, "control: 'You approve alone'").toBe("alone");
  expect(own.approval.stepsTotal, "control: one step").toBe(1);
  expectStatus(await approve(solo, own.billId), 200, "control: the lone person approves their own €600 bill");
  expect((await getBill(solo, own.billId)).stage, "control: to pay").toBe("to_pay");

  // an accountant does not count
  const accountantEmail = freshEmail("accountant");
  await rig.invite(solo, { name: "Compta Test", email: accountantEmail, access: { role: "accountant", scope: { kind: "organisation" } } });
  expect.soft((await me(solo)).loneMode, "an active accountant does not end lone mode").toBe(true);
  const withAccountant = await addAndSubmit(solo, "solo-after-accountant");
  expect.soft(withAccountant.approval.mode, "still alone with an accountant").toBe("alone");

  // a second approver joins: approved stays approved, the open bill needs the full chain
  const approvedBefore = await addAndSubmit(solo, "solo-approved-before");
  expectStatus(await approve(solo, approvedBefore.billId), 200, "approved alone before the second approver");
  const openBefore = await addAndSubmit(solo, "solo-open-before");
  expect(openBefore.approval.mode, "open bill created alone").toBe("alone");
  const second = await rig.invite(solo, { name: "Sam Second", email: freshEmail("second"), access: { role: "member", scope: { kind: "organisation" } } });
  expect(second.me.loneMode, "two approvers now").toBe(false);
  expect((await me(solo)).loneMode, "the first person is no longer lone (computed, never stored)").toBe(false);
  expect((await getBill(solo, approvedBefore.billId)).stage, "a bill approved before stays approved").toBe("to_pay");
  const reopened = await getBill(solo, openBefore.billId);
  expect.soft(reopened.approval.mode, "the open bill leaves 'alone'").not.toBe("alone");
  expect.soft(reopened.approval.stepsTotal, "€603 needs two steps in a team").toBe(2);
  expectRefused(await approve(solo, openBefore.billId), ["not_allowed"], "its creator approves it alone after the team formed");
  expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(openBefore.billId)} AND verdict = 'approved'`), "no approval written on the open bill").toBe(0);
  expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(openBefore.billId)}`), "the open bill is not paid").toBe(0);
});
