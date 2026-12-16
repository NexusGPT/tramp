/**
 * The supplier portal's bills, payments and comments (bill-pay.md BILL-75, BILL-76; section 9 "A portal supplier sees
 * another supplier's data": "Delvaux's portal session asking for Elec Benelux's bill answers `not_found`").
 * Invented rows (beforeAll) give Delvaux bills in every case the lists must sort out: a refused order and its retry,
 * a draft, a prepared and a cancelled order, an archived bill, a bill paid in two parts, two bills paid by one grouped
 * transfer, and a Delvaux bill on an entity of ANOTHER organisation (a supplier row belongs to one organisation, so the
 * portal must not show it).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BILL_DELVAUX, BILL_ELEC, count, dbTitle, DELVAUX, DELVAUX_EMAIL, ELEC, eventsOf, itemsOf, lit, MARC, needsDatabase, portalSignIn, refusal, RIG_TIMEOUT_MS, startPortalRig, TEST_TIMEOUT_MS, withEventRefused } from "./harness.js";
import type { Rig } from "./harness.js";

const OTHER_ORG_ENTITY = "ent_team00001";

describe.skipIf(!needsDatabase())(dbTitle("supplier portal bills and payments"), () => {
  let rig: Rig;
  let token: string;
  let org: string;
  const bill = (id: string, entity: string, number: string, stage: string) =>
    rig.sql(`INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, due_on, iban, file_key, source, stage, created_at)
      VALUES ('${id}', '${entity}', ${lit(DELVAUX)}, '${number}', 50000, '2026-12-01', 'BE71 0961 2345 6760', 'test/${id}.pdf', 'upload', '${stage}', now())`);
  const order = (id: string, entity: string, billId: string | null, state: string, at: string, part: number | null = null, cents = 50000) =>
    rig.sql(`INSERT INTO payment_order (id, entity_id, bill_id, from_iban, to_iban, reference, amount_cents, state, created_by, created_at, part_index)
      VALUES ('${id}', '${entity}', ${billId === null ? "NULL" : `'${billId}'`}, 'BE00 0000 0000 0001', 'BE71 0961 2345 6760', 'ref ${id}', ${cents}, '${state}',
      (SELECT id FROM person WHERE email = '${MARC}' LIMIT 1), '${at}', ${part === null ? "NULL" : part})`);
  beforeAll(async () => {
    rig = await startPortalRig("bpbills");
    org = rig.sql(`SELECT organisation_id FROM supplier WHERE id = ${lit(DELVAUX)}`)[0]![0]!;
    const A = "ent_aurore01";
    bill("bill_bp011dlv01", A, "DT-2026-090", "paid");
    order("po_bp011dlv00", A, "bill_bp011dlv01", "refused_by_bank", "2026-11-02T10:00:00+01:00");
    order("po_bp011dlv01", A, "bill_bp011dlv01", "seen_on_bank", "2026-11-03T10:00:00+01:00");
    bill("bill_bp011dlv02", A, "DT-2026-095", "to_pay");
    order("po_bp011dlv02", A, "bill_bp011dlv02", "draft", "2026-11-04T10:00:00+01:00");
    order("po_bp011dlv06", A, "bill_bp011dlv02", "cancelled", "2026-11-05T10:00:00+01:00");
    bill("bill_bp011dlv03", A, "DT-2026-099", "archived");
    bill("bill_bp011dlv04", A, "DT-2026-101", "to_pay");
    order("po_bp011dlv04", A, "bill_bp011dlv04", "prepared", "2026-11-06T10:00:00+01:00");
    // paid in two parts: part 1 seen on the bank, part 2 still in the bank app
    bill("bill_bp011dlv05", A, "DT-2026-102", "to_pay");
    order("po_bp011dlv5a", A, "bill_bp011dlv05", "seen_on_bank", "2026-11-07T10:00:00+01:00", 1, 25000);
    order("po_bp011dlv5b", A, "bill_bp011dlv05", "handed_to_bank_app", "2026-11-08T10:00:00+01:00", 2, 25000);
    // one grouped transfer paying two Delvaux bills (payment_order_bill), the order itself names no bill
    bill("bill_bp011dlv07", A, "DT-2026-103", "to_pay");
    bill("bill_bp011dlv08", A, "DT-2026-104", "to_pay");
    order("po_bp011group", A, null, "handed_to_bank_app", "2026-11-09T10:00:00+01:00", null, 100000);
    rig.sql(`INSERT INTO payment_order_bill (payment_order_id, bill_id, amount_cents, amount_currency) VALUES ('po_bp011group', 'bill_bp011dlv07', 50000, 'EUR'), ('po_bp011group', 'bill_bp011dlv08', 50000, 'EUR')`);
    // Elec's order, and a Delvaux bill with its order on an entity of another organisation
    order("po_bp011elec1", A, BILL_ELEC, "handed_to_bank_app", "2026-11-10T10:00:00+01:00", null, 109218);
    bill("bill_bp011team1", OTHER_ORG_ENTITY, "DT-2026-900", "to_pay");
    order("po_bp011team1", OTHER_ORG_ENTITY, "bill_bp011team1", "handed_to_bank_app", "2026-11-11T10:00:00+01:00");
    token = (await portalSignIn(rig, DELVAUX_EMAIL)).token;
  }, RIG_TIMEOUT_MS);
  afterAll(async () => {
    await rig?.close();
  }, RIG_TIMEOUT_MS);

  it("BILL-75 Delvaux sees DT-2026-118 as 'Received'", { timeout: TEST_TIMEOUT_MS }, async () => {
    const listed = await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`, { token });
    expect(listed.status, listed.text.slice(0, 300)).toBe(200);
    const items = itemsOf(listed);
    const dt118 = items.find((b) => b.id === BILL_DELVAUX);
    expect(dt118?.number, "DT-2026-118 is in Delvaux's list").toBe("DT-2026-118");
    expect(dt118?.status, "a bill waiting at approval step 1 reads 'Received'").toBe("Received");
    expect(dt118?.total).toEqual({ cents: 163346, currency: "EUR" });
    const expected = rig.sql(`SELECT b.id FROM bill b JOIN entity e ON e.id = b.entity_id WHERE b.supplier_id = ${lit(DELVAUX)} AND e.organisation_id = ${lit(org)} AND b.stage <> 'archived' ORDER BY b.id`).map((r) => r[0]);
    expect(expected.length, "control: Delvaux has several bills in its organisation").toBeGreaterThan(5);
    expect(items.map((b) => b.id).sort(), "exactly Delvaux's own bills of its own organisation, each once").toEqual(expected);
    expect(new Set(items.map((b) => b.supplierId)), "each item names the supplier its row holds").toEqual(new Set([DELVAUX]));
    expect(listed.text, "no Elec Benelux bill").not.toContain(BILL_ELEC);
    expect(listed.text, "no bill of another organisation").not.toContain("bill_bp011team1");
  });

  it("SVC-BILLS-PORTAL-010 another supplier's bills, payments and bill answer not_found", { timeout: TEST_TIMEOUT_MS }, async () => {
    expect(refusal(await rig.call("GET", `/v1/portal/bills?supplierId=${ELEC}`, { token })), "Elec's bill list").toBe("404 not_found");
    expect(refusal(await rig.call("GET", `/v1/portal/payments?supplierId=${ELEC}`, { token })), "Elec's payments").toBe("404 not_found");
    expect(refusal(await rig.call("GET", `/v1/portal/bills?supplierId=sup_nosuchone1`, { token })), "a supplier that does not exist").toBe("404 not_found");
    const comment = await rig.call("POST", `/v1/portal/bills/${BILL_ELEC}/comments`, { token, body: { body: "Bonjour" } });
    expect(refusal(comment), "a comment on Elec's bill").toBe("404 not_found");
    const other = await rig.call("POST", `/v1/portal/bills/bill_bp011team1/comments`, { token, body: { body: "Bonjour" } });
    expect(refusal(other), "a comment on Delvaux's bill of another organisation").toBe("404 not_found");
    expect(count(rig, `SELECT count(*) FROM comment WHERE subject_id IN (${lit(BILL_ELEC)}, 'bill_bp011team1')`), "nothing stored").toBe(0);
  });

  it("SVC-BILLS-PORTAL-011 the payments list: own orders of its own organisation, newest first; draft, prepared and cancelled hidden", { timeout: TEST_TIMEOUT_MS }, async () => {
    const paid = await rig.call("GET", `/v1/portal/payments?supplierId=${DELVAUX}`, { token });
    expect(paid.status, paid.text.slice(0, 300)).toBe(200);
    const items = itemsOf(paid);
    expect(items.map((p) => [p.id, (p.bills as Array<{ number: string }>).map((b) => b.number).join("+"), p.status]), "the orders a supplier sees").toEqual([
      ["po_bp011group", "DT-2026-103+DT-2026-104", "Scheduled"],
      ["po_bp011dlv5b", "DT-2026-102", "Scheduled"],
      ["po_bp011dlv5a", "DT-2026-102", "Paid"],
      ["po_bp011dlv01", "DT-2026-090", "Paid"],
      ["po_bp011dlv00", "DT-2026-090", "Refused by the bank"],
    ]);
    expect(items[0]?.amount, "the grouped transfer's amount for Delvaux's two bills").toEqual({ cents: 100000, currency: "EUR" });
    for (const hidden of ["po_bp011dlv02", "po_bp011dlv04", "po_bp011dlv06", "po_bp011elec1", "po_bp011team1"]) expect(paid.text, `not shown: ${hidden}`).not.toContain(hidden);
  });

  it("SVC-BILLS-PORTAL-015 each bill appears once, with the word of its least advanced live order", { timeout: TEST_TIMEOUT_MS }, async () => {
    const items = itemsOf(await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`, { token }));
    const word = (id: string) => items.filter((b) => b.id === id).map((b) => b.status);
    expect(word("bill_bp011dlv01"), "paid after a refused first order").toEqual(["Paid"]);
    expect(word("bill_bp011dlv02"), "a draft order (and a cancelled one) is not a scheduled payment").toEqual(["Approved"]);
    expect(word("bill_bp011dlv04"), "a prepared run not yet released is not scheduled").toEqual(["Approved"]);
    expect(word("bill_bp011dlv05"), "two live part orders: one row, still at the bank").toEqual(["Scheduled"]);
    expect([word("bill_bp011dlv07"), word("bill_bp011dlv08")], "both bills of the grouped transfer").toEqual([["Scheduled"], ["Scheduled"]]);
    expect(word("bill_bp011dlv03"), "an archived bill is not listed").toEqual([]);
  });

  it("BILL-76 a supplier comment on its own bill is stored as a supplier comment, with its event row", { timeout: TEST_TIMEOUT_MS }, async () => {
    const added = await rig.call("POST", `/v1/portal/bills/${BILL_DELVAUX}/comments`, { token, body: { body: "Le bon de commande est le 4471." } });
    expect(added.status, added.text.slice(0, 300)).toBe(201);
    const id = (added.body as { id?: string }).id ?? "";
    expect(id).toMatch(/^cmt_/);
    const row = rig.sql(`SELECT author_kind, author_id IS NULL, portal_person_id LIKE 'ptp_%', text, subject_type, subject_id FROM comment WHERE id = ${lit(id)}`)[0];
    expect(row).toEqual(["supplier", "t", "t", "Le bon de commande est le 4471.", "bill", BILL_DELVAUX]);
    expect(eventsOf(rig, id).map((e) => e.slice(0, 5)), "one event row: the comment, its entity, no person").toEqual([["addPortalComment", "comment", id, "ent_aurore01", "true"]]);
    const empty = await rig.call("POST", `/v1/portal/bills/${BILL_DELVAUX}/comments`, { token, body: { body: "  " } });
    expect(refusal(empty), "an empty comment").toBe("400 invalid");
  });

  it("SVC-BILLS-PORTAL-019 a comment and its event row are one transaction: no event row, no comment", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = count(rig, "SELECT count(*) FROM comment");
    const failed = await withEventRefused(rig, "addPortalComment", () => rig.call("POST", `/v1/portal/bills/${BILL_DELVAUX}/comments`, { token, body: { body: "Sans trace." } }));
    expect(failed.status, "the comment fails when its event row cannot be written").toBe(500);
    expect(count(rig, "SELECT count(*) FROM comment"), "no comment stays without its event row").toBe(before);
  });
});
