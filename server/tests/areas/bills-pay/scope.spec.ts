import { describe, expect } from "vitest";
import { call, done, freshEmail, idOf, lit, money, refused, SEED, signInMarc, SOFIA } from "../../high-risk/v2/payables/kit.js";
import { row } from "./area.js";
import { orderRow, ordersOfBill, runOf } from "./helpers.js";

/**
 * Scope (16 Dec read, promise 5, MISSING): an order, credit or run id of another organisation, or of a company outside
 * a member's invite, answers not_found on every route of this part that takes one, and nothing of it changes.
 * The seed's paid order of Papeterie Ouest (Aurore) is po_po1180000.
 */
const PAID_ORDER = "po_po1180000";

describe("bills-pay scope: ids outside the caller's organisation or companies", () => {
  row("BILL-scope", "another organisation's order, credit and run ids answer not_found, and nothing changes", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const batchId = await runOf(rig, marc, [SEED.bill.elec]);
    const orderId = ordersOfBill(rig, SEED.bill.elec)[0]!;
    const credit = await call(rig, marc, "addCredit", { body: { supplierId: SEED.supplier.brasserie, number: "CN-SCOPE-1", amount: money(10000) } });
    done(credit, "addCredit", "Marc's organisation keeps a credit note");
    const creditId = idOf(credit.body, "supplier_credit", "addCredit");

    const olga = await rig.signUp({ email: freshEmail("olga"), personName: "Olga Other", organisationName: "Other Organisation", firstEntityName: "Other Company" });
    const otherOrg = olga.me.organisation.id;
    const otherEntity = olga.me.entitiesInScope[0]!.id;
    // a bill of Olga's own, so applyCredit passes the body's scope and reaches the credit id
    rig.sql(
      `INSERT INTO supplier (id, organisation_id, name) VALUES ('sup_otherorg01', ${lit(otherOrg)}, 'Other Supplier');
       INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, due_on, iban, file_key, source, stage, created_at)
       VALUES ('bill_otherorg01', ${lit(otherEntity)}, 'sup_otherorg01', 'OO-1', 5000, 'EUR', '2026-12-01', 'BE00 0000 0000 0999', 'x/oo-1.pdf', 'upload', 'to_pay', '2026-11-17T09:00:00+01:00')`,
    );

    refused(await call(rig, olga, "cancelPaymentOrder", { params: { orderId } }), "not_found", "cancel another organisation's order");
    refused(await call(rig, olga, "retryPaymentOrders", { body: { orderIds: [orderId] } }), "not_found", "retry another organisation's order");
    refused(await call(rig, olga, "getRemittance", { params: { orderId: PAID_ORDER } }), "not_found", "another organisation's remittance");
    refused(await call(rig, olga, "sendRemittance", { params: { orderId: PAID_ORDER }, body: { tapToken: "any-token-0123456789" } }), "not_found", "send another organisation's remittance");
    refused(await call(rig, olga, "releasePaymentRun", { params: { batchId }, body: { requestedDate: "2026-11-17" } }), "not_found", "release another organisation's run");
    refused(await call(rig, olga, "createPaymentRun", { body: { name: "theirs", billIds: [SEED.bill.elec] } }), "not_found", "a run of another organisation's bill");
    refused(await call(rig, olga, "applyCredit", { params: { creditId }, body: { billId: "bill_otherorg01", amount: money(100) } }), "not_found", "apply another organisation's credit");
    const list = await call(rig, olga, "listCredits", {});
    done(list, "listCredits", "Olga's credits");
    expect(list.text, "another organisation's credit is not listed").not.toContain(creditId);

    expect(orderRow(rig, orderId)[0], "the order is untouched").toBe("draft");
    expect(rig.sql(`SELECT state FROM payment_batch WHERE id = ${lit(batchId)}`)[0]?.[0], "the run is still open").toBe("open");
    expect(rig.sql(`SELECT amount_left_cents FROM supplier_credit WHERE id = ${lit(creditId)}`)[0]?.[0], "the credit is untouched").toBe("10000");
    expect(rig.seen.length, "no bank call").toBe(0);
  });

  row("BILL-scope", "a member answers not_found for an order or run of a company outside the invite", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const batchId = await runOf(rig, marc, [SEED.bill.elec]);
    const orderId = ordersOfBill(rig, SEED.bill.elec)[0]!;
    const sofia = await rig.signIn(SOFIA); // member of Centre Lumen only; the bills above are Aurore's
    refused(await call(rig, sofia, "cancelPaymentOrder", { params: { orderId } }), "not_found", "cancel an Aurore order");
    refused(await call(rig, sofia, "getRemittance", { params: { orderId: PAID_ORDER } }), "not_found", "read an Aurore remittance");
    refused(await call(rig, sofia, "sendRemittance", { params: { orderId: PAID_ORDER }, body: { tapToken: "any-token-0123456789" } }), "not_found", "send an Aurore remittance");
    refused(await call(rig, sofia, "releasePaymentRun", { params: { batchId }, body: { requestedDate: "2026-11-17" } }), "not_found", "release an Aurore run");
    expect(orderRow(rig, orderId)[0], "the order is untouched").toBe("draft");
    expect(rig.sql(`SELECT state FROM payment_batch WHERE id = ${lit(batchId)}`)[0]?.[0], "the run is still open").toBe("open");
  });
});
