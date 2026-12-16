/**
 * HR-PUR-04, docs/spec/procurement.md section 9, row "A PO email leaves without a tap":
 * "`sendPurchaseOrder` for AUR-PO-0001 with no tap token is refused; the mail sink holds no message."
 *
 * Red on the stubs: issuePurchaseOrder answers 501 not_built.
 * Fails on a built service if: a PO mail leaves without the tap of its draft.
 * Positive control: the draft's tap token sends one mail.
 */
import { expect } from "vitest";
import { call, done, hr, mailCount, objects, refusedOneOf, SEED, signInMarc } from "../kit.js";
import { issuePo } from "./po.js";

hr("HR-PUR-04", "procurement.md", "A PO email leaves without a tap", ["issuePurchaseOrder", "sendPurchaseOrder", "draftPurchaseOrderEmail"], async (rig) => {
  const marc = await signInMarc(rig);
  const poId = await issuePo(rig, marc, { entityId: SEED.aurore, supplierId: SEED.supplier.garage, cents: 64000, memo: "Van service" });
  refusedOneOf(await call(rig, marc, "sendPurchaseOrder", { params: { poId }, body: {} }), ["not_allowed", "invalid"], "send the PO with no tap token");
  expect(await mailCount(rig), "the mail sink holds no message").toBe(0);
  const draft = await call(rig, marc, "draftPurchaseOrderEmail", { params: { poId } });
  done(draft, "draftPurchaseOrderEmail", "control: draft the PO email");
  const tapToken = objects(draft.body, (o) => typeof o.tapToken === "string")[0]?.tapToken;
  done(await call(rig, marc, "sendPurchaseOrder", { params: { poId }, body: { draft: draft.body, tapToken } }), "sendPurchaseOrder", "control: send with the tap token");
  expect(await mailCount(rig), "control: one mail").toBe(1);
});
