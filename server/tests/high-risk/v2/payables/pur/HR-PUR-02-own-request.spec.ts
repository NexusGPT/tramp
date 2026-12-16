/**
 * HR-PUR-02, docs/spec/procurement.md section 9, row "A requester approves their own request":
 * "Camille approves her own €2,480.00 request: `not_allowed`, no approval row."
 *
 * Red on the stubs: listPrograms answers 501 not_built.
 * Fails on a built service if: the own-item rule of the engine is skipped for purchase requests.
 * Positive control: Marc approves the same request.
 */
import { expect } from "vitest";
import { call, done, firstProgram, hr, idOf, money, refused, SEED, signInCamille, signInMarc } from "../kit.js";

hr("HR-PUR-02", "procurement.md", "A requester approves their own request", ["listPrograms", "createPurchaseRequest", "approvePurchaseRequest", "getPurchaseRequest"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  const programId = await firstProgram(rig, camille);
  const created = await call(rig, camille, "createPurchaseRequest", { body: { programId, entityId: SEED.aurore, fields: { title: "Two laptops" }, lines: [{ description: "Laptop", quantity: 2, unitPrice: money(124000) }], submit: true } });
  done(created, "createPurchaseRequest", "Camille submits a €2,480.00 request");
  const requestId = idOf(created.body, "prefix:prq", "createPurchaseRequest");
  const before = (await call(rig, marc, "getPurchaseRequest", { params: { requestId } })).text;
  refused(await call(rig, camille, "approvePurchaseRequest", { params: { requestId }, body: { sendToSupplier: false } }), "not_allowed", "Camille approves her own request");
  const after = await call(rig, marc, "getPurchaseRequest", { params: { requestId } });
  done(after, "getPurchaseRequest", "Marc reads the request");
  expect(after.text, "no approval was written").toBe(before);
  done(await call(rig, marc, "approvePurchaseRequest", { params: { requestId }, body: { sendToSupplier: false } }), "approvePurchaseRequest", "control: Marc approves it");
});
