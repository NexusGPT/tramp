/**
 * Protects docs/spec/reimbursements.md section 9, row 1 "An employee reads another person's pay-back":
 * "Inès asks `GET /v1/pay-backs/pb_tomas01` (Tomas's, same centre) and gets `not_found`, not the record".
 *
 * Fails first on: the stub (getPayBack answers 501).
 * Fails on the built service if: Inès gets 200 or 403, or a body unlike a missing id's.
 * Positive controls: Tomas reads his pay-back; Marc (finance lead) reads it.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, insert, missingId, ok, payBackRow, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["getPayBack"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh01");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-013 PAY 1: Inès gets not_found for Tomas's pay-back in her own centre", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  const tomas = await person(rig, g.marc, "Tomas Janssens", "member", [g.aurore]);
  const pb = payBackRow(1, g.org, tomas.personId, 4680);

  await requireServed(rig, tomas, ["getPayBack"]);
  const [id] = insert(rig, pb);

  expect((await ok<{ id: string }>(rig, tomas, "getPayBack", { params: { payBackId: id! } }, "control: Tomas reads his pay-back")).id).toBe(id);
  await ok(rig, g.marc, "getPayBack", { params: { payBackId: id! } }, "control: Marc reads it");
  const real = await call(rig, ines, "getPayBack", { params: { payBackId: id! } });
  const missing = await call(rig, ines, "getPayBack", { params: { payBackId: missingId("pb") } });
  expectCode(real, "not_found", "Inès asks for Tomas's pay-back");
  expect(real.text.split(id!).join("<id>"), "the answer equals a missing id's").toBe(missing.text.split(missingId("pb")).join("<id>"));
});
