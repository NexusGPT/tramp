/**
 * HR-PUR-09, docs/spec/procurement.md section 9, row "A movement matched to two POs":
 * "Matching movement `mv_cardlum01` to a second PO answers `conflict`." (A Lumen card movement of the seed.)
 *
 * Red on the stubs: issuePurchaseOrder answers 501 not_built.
 * Fails on a built service if: one movement is matched to two POs.
 * Positive control: the first match is made.
 */
import { expect } from "vitest";
import { call, done, hr, refused, SEED, signInMarc } from "../kit.js";
import { issuePo } from "./po.js";

hr("HR-PUR-09", "procurement.md", "A movement matched to two POs", ["issuePurchaseOrder", "matchToPurchaseOrder"], async (rig) => {
  const marc = await signInMarc(rig);
  const mv = rig.sql(`SELECT id FROM movement WHERE entity_id = '${SEED.lumen}' ORDER BY date DESC LIMIT 1`)[0]?.[0];
  expect(mv, "control: the seed holds a Lumen movement").toBeDefined();
  const po1 = await issuePo(rig, marc, { entityId: SEED.lumen, supplierId: SEED.supplier.brasserie, cents: 25000, memo: "Drinks, event 1" });
  const po2 = await issuePo(rig, marc, { entityId: SEED.lumen, supplierId: SEED.supplier.brasserie, cents: 25000, memo: "Drinks, event 2" });
  done(await call(rig, marc, "matchToPurchaseOrder", { body: { poId: po1, subject: { type: "movement", id: mv! } } }), "matchToPurchaseOrder", "control: the movement matches the first PO");
  refused(await call(rig, marc, "matchToPurchaseOrder", { body: { poId: po2, subject: { type: "movement", id: mv! } } }), "conflict", "the same movement to a second PO");
});
