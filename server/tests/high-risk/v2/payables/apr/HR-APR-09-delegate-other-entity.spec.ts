/**
 * HR-APR-09, docs/spec/approvals.md section 9: "A delegation opens another entity's data":
 * "Marc picks a Lumen-only member as his delegate: `invalid` naming `delegateId`."
 *
 * Red on the stubs: setDelegation answers 501 not_built.
 * Fails on a built service if: a delegate whose scope is narrower than the delegator's is accepted.
 * Positive control: Paul (finance lead, whole organisation) is accepted.
 */
import { expect } from "vitest";
import { call, done, hr, person, refused, SOFIA, signInMarc } from "../kit.js";

hr("HR-APR-09", "approvals.md", "A delegation opens another entity's data", ["setDelegation"], async (rig) => {
  const marc = await signInMarc(rig);
  const sofia = await rig.signIn(SOFIA);
  const delegate = (delegateId: string) => call(rig, marc, "setDelegation", { params: { personId: marc.personId }, body: { delegateId, startsOn: "2026-11-17", endsOn: "2026-11-30", followCalendar: false } });
  const bad = await delegate(sofia.personId);
  refused(bad, "invalid", "Marc picks Sofia (Lumen only)");
  expect(bad.text, "the refusal names delegateId").toContain("delegateId");
  const paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation");
  done(await delegate(paul.personId), "setDelegation", "control: Paul is accepted");
});
