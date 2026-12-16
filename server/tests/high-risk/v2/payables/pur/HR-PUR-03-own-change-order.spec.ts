/**
 * HR-PUR-03, docs/spec/procurement.md section 9, row "A change order approved by its asker":
 * "Thomas asks a change on COB-PO-0003 and approves it: `not_allowed`."
 *
 * Red on the stubs: issuePurchaseOrder answers 501 not_built.
 * Fails on a built service if: a change order's asker can approve it.
 * Positive control: Marc approves the change order.
 */
import { call, done, hr, idOf, money, person, refused, SEED, signInMarc } from "../kit.js";
import { issuePo } from "./po.js";

hr("HR-PUR-03", "procurement.md", "A change order approved by its asker", ["issuePurchaseOrder", "askChangeOrder", "approvePurchaseRequest"], async (rig) => {
  const marc = await signInMarc(rig);
  const thomas = await person(rig, marc, "Thomas Wouters", "member", [SEED.cobalt]);
  const poId = await issuePo(rig, marc, { entityId: SEED.cobalt, supplierId: "sup_hendrick1", cents: 120000, memo: "Print run" });
  const asked = await call(rig, thomas, "askChangeOrder", { params: { poId }, body: { changes: { lines: [{ description: "Print run", quantity: 1, unitPrice: money(145200) }] } } });
  done(asked, "askChangeOrder", "Thomas asks a change to €1,452.00");
  const requestId = idOf(asked.body, "prefix:prq", "askChangeOrder");
  refused(await call(rig, thomas, "approvePurchaseRequest", { params: { requestId }, body: { sendToSupplier: false } }), "not_allowed", "Thomas approves his own change order");
  done(await call(rig, marc, "approvePurchaseRequest", { params: { requestId }, body: { sendToSupplier: false } }), "approvePurchaseRequest", "control: Marc approves it");
});
