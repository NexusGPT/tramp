/**
 * HR-APR-08, docs/spec/approvals.md section 9: "A flow is shown to a person outside its entity":
 * "An Aurore-only member reads `GET /v1/approvals/{flowId}` of a Cobalt bill: `not_found`, the same body as a
 * missing flow."
 *
 * Red on the stubs: listApprovals answers 501 not_built.
 * Fails on a built service if: a flow is read without the reader's entities, or answers 403.
 */
import { expect } from "vitest";
import { addBill, call, flowOf, hr, money, readValues, refused, SEED, signInCamille, signInMarc, YANN } from "../kit.js";

hr("HR-APR-08", "approvals.md", "A flow is shown to a person outside its entity", ["listApprovals", "getApprovalFlow"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const yann = await rig.signIn(YANN);
  const billId = await addBill(rig, yann, SEED.cobalt, "cobalt-1");
  const flowId = await flowOf(rig, marc, billId);
  const real = await call(rig, camille, "getApprovalFlow", { params: { flowId } });
  const missing = await call(rig, camille, "getApprovalFlow", { params: { flowId: "aflw_zz0000hr08" } });
  refused(real, "not_found", "Camille (Aurore) reads the Cobalt bill's flow");
  expect(real.text.split(flowId).join("<id>"), "the same body as a missing flow").toBe(missing.text.split("aflw_zz0000hr08").join("<id>"));
}, { fixtures: { "cobalt-1": readValues({ supplier: "Hendrickx Print", invoiceNumber: "HP-C01", total: money(31000), dueOn: "2026-12-12", iban: "BE83 0000 0000 9753" }) } });
