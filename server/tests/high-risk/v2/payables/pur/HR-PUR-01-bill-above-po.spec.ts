/**
 * HR-PUR-01, docs/spec/procurement.md section 9, row "A bill above its PO is paid":
 * "Cobalt's €1,452.00 bill matched to COB-PO-0003 (€1,200.00, limit 5%): `approveBill` answers `not_allowed` and
 * `createPaymentOrder` is never called." Rule: a bill above the PO plus the overbilling allowance is refused
 * approval until a change order, another PO or an unmatch.
 *
 * Red on the stubs: setPurchaseOrderSettings answers 501 not_built.
 * Fails on a built service if: approval ignores the PO match, or a payment order is written.
 * Positive control: after the unmatch the same approval is given.
 */
import { expect } from "vitest";
import { addBill, approveV1, call, count, done, hr, idOf, lit, money, person, readValues, refused, SEED, signInMarc } from "../kit.js";
import { issuePo } from "./po.js";

hr("HR-PUR-01", "procurement.md", "A bill above its PO is paid", ["setPurchaseOrderSettings", "issuePurchaseOrder", "matchToPurchaseOrder", "unmatchPurchaseOrder"], async (rig) => {
  const marc = await signInMarc(rig);
  done(await call(rig, marc, "setPurchaseOrderSettings", { params: { entityId: SEED.cobalt }, body: { numberPrefix: "COB-PO-", overbillingPercentBp: 500, overbillingAmount: money(5000) } }), "setPurchaseOrderSettings", "Cobalt allows 5% (or €50.00) over a PO");
  const thomas = await person(rig, marc, "Thomas Wouters", "member", [SEED.cobalt]);
  const poId = await issuePo(rig, marc, { entityId: SEED.cobalt, supplierId: "sup_hendrick1", cents: 120000, memo: "Print run" });
  const billId = await addBill(rig, thomas, SEED.cobalt, "hendrickx-1452");
  const match = await call(rig, marc, "matchToPurchaseOrder", { body: { poId, subject: { type: "bill", id: billId } } });
  done(match, "matchToPurchaseOrder", "the €1,452.00 bill is matched to the €1,200.00 PO");
  refused(await approveV1(rig, marc, billId), "not_allowed", "Marc approves the bill above its PO");
  expect(count(rig, `SELECT count(*) FROM payment_order WHERE bill_id = ${lit(billId)}`), "no payment order").toBe(0);
  expect(rig.bankCalls.length, "createPaymentOrder never reached the bank").toBe(0);
  done(await call(rig, marc, "unmatchPurchaseOrder", { params: { matchId: idOf(match.body, "po_match", "matchToPurchaseOrder") } }), "unmatchPurchaseOrder", "control: unmatch");
  done(await approveV1(rig, marc, billId), "approveBill", "control: the unmatched bill is approved");
}, { fixtures: { "hendrickx-1452": readValues({ supplier: "Hendrickx Print", invoiceNumber: "HP-9901", total: money(145200), dueOn: "2026-12-16", iban: "BE83 0000 0000 9753" }) } });
