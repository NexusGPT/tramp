/**
 * Protects docs/spec/budgets.md section 9, row 14 "A limit's policy opens another entity's item to the wrong approver
 * (approvals.md HR-APR-20)":
 * "`PATCH /v1/limits/lim_lumlunch` with `approvalPolicyId: apol_aurpb01` (an Aurore policy on a Lumen limit) must
 * answer `invalid`, and a Lumen pay-back on it must route by Lumen's pay-back policy."
 *
 * Fails first on: the stub (getLimit answers 501).
 * Fails on the built service if: the PATCH is accepted or the limit keeps the Aurore policy; the Lumen pay-back's flow
 * runs on the Aurore policy's version.
 * Positive control: the Lumen policy on the Lumen limit is accepted.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { call, expectCode, fileOf, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeLimit } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createLimit", "createPayBack", "createPolicy", "getApprovalPoliciesPolicy", "getLimit", "getPayBack", "submitPayBack", "updateLimit"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh14", { fixtures: { "tms-lunch-14": readValues({ supplier: "Brasserie du Parc", total: money(1400), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-055 BUD 14: an Aurore policy on a Lumen limit is invalid, and Lumen pay-backs route by Lumen's policy", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const noah = await person(rig, g.marc, "Noah Lumen", "member", [g.lumen]);
  await requireServed(rig, g.marc, ["getLimit", "getApprovalPoliciesPolicy", "getPayBack"]);
  const policy = async (entityId: string) => (await ok<{ id: string }>(rig, g.marc, "createPolicy", { body: { entityId, subjectType: "pay_back", programId: null, startFrom: "default" } }, `a pay-back policy for ${entityId}`)).id;
  const aurorePolicy = await policy(g.aurore);
  const lumenPolicy = await policy(g.lumen);
  const lunch = await makeLimit(rig, g.marc, { name: "Lumen lunch", entityId: g.lumen, cents: 30000, memberIds: [noah.personId], ownerId: g.marc.personId });

  expectCode(await call(rig, g.marc, "updateLimit", { params: { limitId: lunch }, body: { approvalPolicyId: aurorePolicy } }), "invalid", "an Aurore policy on the Lumen limit");
  await ok(rig, g.marc, "updateLimit", { params: { limitId: lunch }, body: { approvalPolicyId: lumenPolicy } }, "control: the Lumen policy on the Lumen limit");

  const pb = await ok<{ id: string }>(rig, noah, "createPayBack", { body: { kind: "purchase", values: { merchant: "Brasserie du Parc", amount: { cents: 1400, currency: "EUR" }, purchaseDate: "2026-11-12", note: null, spendLimitId: lunch }, receipts: [fileOf("tms-lunch-14")] } }, "Noah's lunch on the Lumen limit");
  await ok(rig, noah, "submitPayBack", { params: { payBackId: pb.id } }, "Noah submits it");
  const flowVersion = rig.sql(`SELECT policy_version_id FROM approval_flow WHERE subject_id = ${lit(pb.id)}`)[0]?.[0];
  const aurVersion = rig.sql(`SELECT current_version_id FROM approval_policy WHERE id = ${lit(aurorePolicy)}`)[0]?.[0];
  expect(flowVersion, "the pay-back has its flow").toBeTruthy();
  expect(flowVersion, "the Lumen pay-back never runs on the Aurore policy").not.toBe(aurVersion);
  expect(rig.sql(`SELECT entity_id FROM approval_flow WHERE subject_id = ${lit(pb.id)}`)[0]?.[0], "the flow is Lumen's").toBe(g.lumen);
});
