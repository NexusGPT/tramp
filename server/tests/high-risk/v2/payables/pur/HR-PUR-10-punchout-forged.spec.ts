/**
 * HR-PUR-10, docs/spec/procurement.md section 9, row "A punchout return forged":
 * "`returnPunchout` with a wrong signature answers `not_allowed` and writes no draft."
 *
 * Red on the stubs: createCatalog answers 501 not_built.
 * Fails on a built service if: a cart returned with a wrong signature becomes a draft request.
 * Positive control: the punchout session exists (startPunchout answered with its id).
 */
import { expect } from "vitest";
import { call, done, hr, objects, refused, SEED, signInCamille, signInMarc } from "../kit.js";

hr("HR-PUR-10", "procurement.md", "A punchout return forged", ["createCatalog", "startPunchout", "returnPunchout", "listPurchaseRequests"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const catalog = await call(rig, marc, "createCatalog", { body: { kind: "punchout", name: "Office supplies", supplierId: SEED.supplier.papeterie, punchoutUrl: "https://punchout.papeterie-ouest.example/start" } });
  done(catalog, "createCatalog", "Marc adds a punchout catalog");
  const catalogId = String(objects(catalog.body, (o) => typeof o.id === "string")[0]?.id ?? "");
  const started = await call(rig, camille, "startPunchout", { params: { catalogId } });
  done(started, "startPunchout", "control: Camille starts a punchout session");
  const sessionId = String(objects(started.body, (o) => typeof o.sessionId === "string")[0]?.sessionId ?? "");
  expect(sessionId, "control: the session id").not.toBe("");
  const drafts = async () => (await call(rig, marc, "listPurchaseRequests", { query: { state: "draft" } })).text;
  const before = await drafts();
  const cart = `<?xml version="1.0"?><cXML><Message><PunchOutOrderMessage><ItemIn quantity="2"><ItemID><SupplierPartID>A4-500</SupplierPartID></ItemID><ItemDetail><UnitPrice><Money currency="EUR">5.90</Money></UnitPrice><Description>Paper A4</Description></ItemDetail></ItemIn></PunchOutOrderMessage></Message></cXML>`;
  refused(await call(rig, null, "returnPunchout", { params: { sessionId }, body: { cxml: cart, signature: "forged-signature-0000" } }), "not_allowed", "a return with a wrong signature");
  expect(await drafts(), "no draft request was written").toBe(before);
});
