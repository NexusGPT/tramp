/**
 * The P1 rows of docs/spec/vendors.md section 3 on the supplier record: SUP-01, SUP-03, SUP-04, SUP-05, SUP-11,
 * SUP-12, SUP-13. One test per row, named by its id, asserting the row's "Check that can fail" cell. Real service,
 * scratch database migrated to 0004 with the demo seed (setup.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerAreaPort } from "../../../src/ports/v2/index.js";
import { dueDateFromTerms } from "../../../src/areas/suppliers/domain/dates.js";
import { supplierPrefill } from "../../../src/areas/suppliers/domain/prefill.js";
import { learnSeenAccounts } from "../../../src/areas/suppliers/jobs/learn-seen-accounts.js";
import { payableAccounts, supplierDueDate } from "../../../src/areas/suppliers/payable.js";
import { addBill, call, done, getBill, idOf, objects, readValues, money, refused, SEED, signInCamille, signInMarc, SOFIA } from "../../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../../high-risk/rig.js";
import { cell, startSupRig, textArray } from "./setup.js";
import type { SupRig } from "./setup.js";

const squash = (s: string) => s.replace(/\s+/g, "");
const NEW_IBAN = "BE34 0019 9471 8821";
const spendOf = (body: unknown, id: string) => (objects(body, (o) => o.id === id && "spend" in o)[0]?.spend as { cents: number } | undefined)?.cents;

let t: SupRig;
let marc: SignedIn;
let camille: SignedIn;
let sofia: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "sup-p1-suppliers", fixtures: { "delvaux-sup05": readValues({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-141", total: money(51000), dueOn: "2026-12-20", iban: NEW_IBAN }) } });
  [marc, camille, sofia] = [await signInMarc(t.rig), await signInCamille(t.rig), await t.rig.signIn(SOFIA)];
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

describe("vendors.md section 3, P1 rows on the supplier record", () => {
  it("SUP-01 a Lumen member sees Delvaux spend €0.00, not Aurore's €1,212.00 paid on 8 Oct 2026", async () => {
    const lumen = await call(t.rig, sofia, "listSuppliers", { query: { search: "Delvaux" } });
    done(lumen, "listSuppliers", "Sofia lists suppliers");
    expect(spendOf(lumen.body, SEED.supplier.delvaux), "Lumen's spend at Delvaux").toBe(0);
    const aurore = Number(cell(t.rig, `SELECT COALESCE(SUM(amount_cents), 0) FROM movement WHERE entity_id = '${SEED.aurore}' AND direction = 'out' AND date >= '2025-11-17' AND replace(counterparty_iban, ' ', '') = '${squash(SEED.iban.delvauxOld)}'`));
    expect(aurore, "control: Aurore paid Delvaux €1,212.00 on 8 Oct 2026").toBeGreaterThanOrEqual(121200);
    const lead = await call(t.rig, marc, "listSuppliers", { query: { search: "Delvaux" } });
    expect(spendOf(lead.body, SEED.supplier.delvaux), "control: Marc's spend counts Aurore").toBe(aurore);
  });

  it("SUP-03 the Delvaux profile lists bill DT-2026-118 (€1,633.46) and the €1,212.00 movement of 8 Oct 2026", async () => {
    const a = await call(t.rig, marc, "getSupplier", { params: { supplierId: SEED.supplier.delvaux } });
    done(a, "getSupplier", "Marc opens Delvaux");
    const bills = (a.body as { bills: Array<{ number: string; total: { cents: number } }> }).bills;
    expect(bills.find((b) => b.number === "DT-2026-118")?.total.cents, "bill DT-2026-118 at €1,633.46").toBe(163346);
    const movements = (a.body as { movements: Array<{ id: string; date: string; amount: { cents: number } }> }).movements;
    expect(movements.find((m) => m.date === "2026-10-08")?.amount.cents, "the movement of 8 Oct 2026 at €1,212.00").toBe(121200);
  });

  it("SUP-04 removing the default contact is refused while another contact exists, until a new default is picked", async () => {
    const s = idOf((await call(t.rig, marc, "createSupplier", { body: { name: "Contacts Test SRL" } })).body, "prefix:sup", "createSupplier");
    const first = await call(t.rig, marc, "contactsSupplier", { params: { supplierId: s }, body: { name: "Anna", email: "anna@contacts-test.example" } });
    done(first, "contactsSupplier", "the first contact");
    const a = idOf(first.body, "supplier_contact", "first contact");
    const second = idOf((await call(t.rig, marc, "contactsSupplier", { params: { supplierId: s }, body: { name: "Ben", phone: "+32 2 000 00 00" } })).body, "supplier_contact", "second contact");
    refused(await call(t.rig, marc, "deleteContact", { params: { supplierId: s, contactId: a } }), "conflict", "remove the default while Ben exists");
    done(await call(t.rig, marc, "updateContact", { params: { supplierId: s, contactId: second }, body: { isDefault: true } }), "updateContact", "pick Ben as the default");
    done(await call(t.rig, marc, "deleteContact", { params: { supplierId: s, contactId: a } }), "deleteContact", "control: Anna goes once Ben is the default");
  });

  it("SUP-05 before the DT-2026-118 payment is read its bill shows New bank account; after, known_ibans holds BE34 0019 9471 8821 and a next bill shows none", async () => {
    expect((await getBill(t.rig, camille, SEED.bill.delvaux)).warnings, "before: New bank account").toContain("new_bank_account");
    const known = () => textArray(cell(t.rig, `SELECT known_ibans FROM supplier WHERE id = '${SEED.supplier.delvaux}'`)).map(squash);
    expect(known(), "before: not known").not.toContain(squash(NEW_IBAN));
    const from = cell(t.rig, `SELECT bank_account_iban FROM movement WHERE entity_id = '${SEED.aurore}' ORDER BY id LIMIT 1`);
    t.rig.sql(`INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, counterparty_iban, reference, bank_id)
      VALUES ('mv_sup05paid01', '${SEED.aurore}', '${from}', '2026-11-20', 'out', 163346, 'Delvaux Transport & Logistique BVBA', '${NEW_IBAN}', '+++118/2026/11845+++', 'sup05-test')`);
    t.rig.sql(`INSERT INTO payment_order (id, entity_id, bill_id, from_iban, to_iban, reference, amount_cents, state, movement_id, created_by, created_at)
      VALUES ('po_sup05paid01', '${SEED.aurore}', '${SEED.bill.delvaux}', '${from}', '${NEW_IBAN}', '+++118/2026/11845+++', 163346, 'seen_on_bank', 'mv_sup05paid01', 'per_marc0001', now())`);
    expect(await learnSeenAccounts(t.job, { today: "2026-11-20", now: "2026-11-20T10:00:00+01:00" }), "one account learned").toBe(1);
    expect(known(), "after: known_ibans holds it").toContain(squash(NEW_IBAN));
    const next = await addBill(t.rig, camille, SEED.aurore, "delvaux-sup05");
    expect((await getBill(t.rig, camille, next)).warnings, "a next bill to it shows no New bank account").not.toContain("new_bank_account");
  });

  it("SUP-11 an IBAN with a wrong check digit answers invalid; an archived account is not offered on Pay", async () => {
    refused(await call(t.rig, camille, "bankAccountsSupplier", { params: { supplierId: SEED.supplier.elec }, body: { iban: "BE68 5390 0754 7035", holderName: "Elec Benelux" } }), "invalid", "a wrong check digit");
    const added = await call(t.rig, camille, "bankAccountsSupplier", { params: { supplierId: SEED.supplier.elec }, body: { iban: "BE68 5390 0754 7034", holderName: "Elec Benelux" } });
    done(added, "bankAccountsSupplier", "control: a right IBAN is proposed");
    done(await call(t.rig, marc, "decideSupplierChange", { params: { changeId: idOf(added.body, "supplier_change", "change") }, body: { decision: "approve" } }), "decideSupplierChange", "Marc approves it");
    const accountId = idOf(added.body, "supplier_bank_account", "account");
    const onPay = async () => (await payableAccounts(t.db.pool, SEED.org, SEED.supplier.elec)).map((a) => squash(a.iban));
    expect(await onPay(), "control: approved, it is on Pay").toContain("BE68539007547034");
    done(await call(t.rig, marc, "archiveBankAccount", { params: { supplierId: SEED.supplier.elec, accountId } }), "archiveBankAccount", "Marc archives it");
    expect(await onPay(), "archived, it is not on Pay").not.toContain("BE68539007547034");
  });

  it("SUP-12 a bill dated 3 Dec 2026 with no due date and 30-day terms is due 2 Jan 2027", async () => {
    expect(dueDateFromTerms("2026-12-03", 30)).toBe("2027-01-02");
    done(await call(t.rig, marc, "editSupplier", { params: { supplierId: SEED.supplier.garage }, body: { paymentTermsDays: 30 } }), "editSupplier", "30-day terms");
    expect(await supplierDueDate(t.db.pool, SEED.org, SEED.supplier.garage, "2026-12-03"), "the due date Pay and intake use").toBe("2027-01-02");
  });

  it("SUP-13 a supplier is pending when a new-supplier policy applies; a bill from Nouveau Fournisseur SRL prefills its VAT number", async () => {
    const plain = await call(t.rig, marc, "createSupplier", { body: { name: "Sans Politique SPRL" } });
    expect((plain.body as { supplier: { status: string } }).supplier.status, "control: no policy, active").toBe("active");
    const off = registerAreaPort("approvals", { submit: async () => ({ flowId: "aflw_sup13test00", state: "waiting" }), stateOf: async () => null }, { standIn: true });
    try {
      const made = await call(t.rig, marc, "createSupplier", { body: { name: "Nouveau Fournisseur SRL", vatNumber: "BE0123456749" } });
      done(made, "createSupplier", "with a New supplier policy");
      expect((made.body as { supplier: { status: string } }).supplier.status, "pending under the policy").toBe("pending");
    } finally {
      off();
    }
    expect(supplierPrefill({ supplier: "Nouveau Fournisseur SRL", vatNumber: "BE0123456749", iban: null, email: null }), "the Create supplier form from the bill's read values").toEqual({ name: "Nouveau Fournisseur SRL", vatNumber: "BE0123456749" });
  });
});
