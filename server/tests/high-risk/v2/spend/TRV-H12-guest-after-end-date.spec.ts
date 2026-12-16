/**
 * Protects docs/spec/travel.md section 9, row 12 "A guest keeps access after the end date":
 * "The guest's session on their `ends_on` date must answer `signed_out`."
 *
 * Two guests are invited by Marc (security-roles.md `invitePerson` with `endsOn`, role `guest`): one ends today
 * (17 Nov 2026 on the service clock), one ends on 20 Nov. Each signs in by email code and reads their own trip list.
 * Fails first on: the stub (listTrips answers 501).
 * Fails on the built service if: the guest ending today reads anything (any answer but 401 signed_out).
 * Positive control: the guest ending on 20 Nov reads the list (200).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, expectStatus, freshEmail, gate, group, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig, SignedIn } from "./kit.js";

const GATE = gate(["listTrips", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("trvh12");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-040 TRV 12: a guest's session on their end date answers signed_out", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["listTrips"]);
  const invite = async (name: string, endsOn: string): Promise<SignedIn> => {
    const email = freshEmail(name.toLowerCase().replace(/[^a-z]/g, ""));
    expectStatus(await rig.call("POST", "/v1/people", { token: g.marc.token, body: { name, email, jobTitle: null, access: { role: "guest", scope: { kind: "entities", entityIds: [g.aurore] } }, endsOn } }), 201, `invite the guest ${name}`);
    return rig.signIn(email);
  };
  const later = await invite("Guest Later", "2026-11-20");
  expectStatus(await call(rig, later, "listTrips"), 200, "control: the guest ending on 20 Nov reads the list");

  const today = await invite("Guest Today", "2026-11-17").catch((e: Error) => e);
  if (today instanceof Error) {
    expect(today.message, "the guest ending today cannot open a session").toMatch(/signed_out|401/);
    return;
  }
  expectCode(await call(rig, today, "listTrips"), "signed_out", "the guest ending today reads the list");
});
