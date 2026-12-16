/** Purchase orders for the PUR tests (procurement.md section 6: issuePurchaseOrder "as createPurchaseRequest, no workflow"). */
import { call, done, idOf, money } from "../kit.js";
import type { Rig, SignedIn } from "../kit.js";

export async function issuePo(rig: Rig, lead: SignedIn, input: { entityId: string; supplierId: string; cents: number; memo?: string }): Promise<string> {
  const a = await call(rig, lead, "issuePurchaseOrder", {
    body: { entityId: input.entityId, supplierId: input.supplierId, memo: input.memo ?? "high-risk test", lines: [{ description: input.memo ?? "Order", quantity: 1, unitPrice: money(input.cents) }] },
  });
  done(a, "issuePurchaseOrder", `issue a PO of ${input.cents} cents`);
  return idOf(a.body, "purchase_order", "issuePurchaseOrder");
}
