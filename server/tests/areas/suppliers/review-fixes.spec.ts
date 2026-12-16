/**
 * The code faults of the independent read (plan-v2/review-svc-suppliers-tests.md, "Code faults no test covers")
 * and promise 2, each pinned by a check that fails on the fault:
 * - FIX-A release returns a supplier to its status before the hold (vendors.md:343);
 * - FIX-C an import changes only suppliers the caller may edit, and never another organisation's;
 * - FIX-D a Belgian IBAN needs its 16 characters and its national check, beside mod-97;
 * - SEED-1 approving the seed's change sch_dtiban01 approves exactly its own account, sba_dtnew0001.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isSupplierPayable, payableAccounts } from "../../../src/areas/suppliers/payable.js";
import { call, done, idOf, refused, SEED, signInCamille, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../../high-risk/rig.js";
import { cell, startSupRig } from "./setup.js";
import type { SupRig } from "./setup.js";

const squash = (s: string) => s.replace(/\s+/g, "");
let t: SupRig;
let marc: SignedIn;
let camille: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "sup-review-fixes" });
  [marc, camille] = [await signInMarc(t.rig), await signInCamille(t.rig)];
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

const csv = (rows: string) => ({ fileName: "suppliers-update.csv", contentType: "text/csv", contentBase64: Buffer.from(`id,name,email,iban\n${rows}\n`).toString("base64") });
const importAs = (who: SignedIn, rows: string) => call(t.rig, who, "importSuppliers", { body: { file: csv(rows), mode: "update", dryRun: false } });
const statusOf = (id: string) => cell(t.rig, `SELECT status FROM supplier WHERE id = '${id}'`);

describe("the faults of the independent read", () => {
  it("FIX-A a pending supplier held and released stays pending and not payable; an active one comes back active", async () => {
    const made = await call(t.rig, marc, "createSupplier", { body: { name: "Hold Pending Test SRL" } });
    const pending = idOf(made.body, "prefix:sup", "createSupplier");
    t.rig.sql(`UPDATE supplier SET status = 'pending' WHERE id = '${pending}'`);
    done(await call(t.rig, marc, "holdSupplier", { params: { supplierId: pending }, body: { reason: "check" } }), "holdSupplier", "hold the pending supplier");
    done(await call(t.rig, marc, "releaseSupplier", { params: { supplierId: pending } }), "releaseSupplier", "release it");
    expect(statusOf(pending), "back to its status before the hold").toBe("pending");
    expect((await isSupplierPayable(t.db.pool, SEED.org, pending)).payable, "still not payable").toBe(false);
    done(await call(t.rig, marc, "holdSupplier", { params: { supplierId: SEED.supplier.papeterie }, body: { reason: "check" } }), "holdSupplier", "hold an active one");
    done(await call(t.rig, marc, "releaseSupplier", { params: { supplierId: SEED.supplier.papeterie } }), "releaseSupplier", "release it");
    expect(statusOf(SEED.supplier.papeterie), "control: an active supplier comes back active").toBe("active");
  });

  it("FIX-C an import changes only suppliers the caller may edit, never another organisation's; its IBAN stays a pending change", async () => {
    const email = () => cell(t.rig, `SELECT email FROM supplier WHERE id = '${SEED.supplier.delvaux}'`);
    const before = email();
    refused(await importAs(camille, `${SEED.supplier.delvaux},Delvaux Transport & Logistique BVBA,pay@attacker.example,`), "invalid", "Camille (no owner) imports Delvaux's email");
    expect(email(), "Delvaux's email is unchanged").toBe(before);
    const other = cell(t.rig, `SELECT email FROM supplier WHERE id = 'sup_teamcarr1'`);
    refused(await importAs(marc, `sup_teamcarr1,TEST Transports Lambert BV,pay@attacker.example,BE68 5390 0754 7034`), "invalid", "another organisation's supplier id");
    expect(cell(t.rig, `SELECT email FROM supplier WHERE id = 'sup_teamcarr1'`), "the other organisation's supplier is unchanged").toBe(other);
    expect(cell(t.rig, `SELECT count(*) FROM supplier_change WHERE supplier_id = 'sup_teamcarr1'`), "no change on it").toBe("0");
    done(await call(t.rig, marc, "setSupplierOwners", { params: { supplierId: SEED.supplier.garage }, body: { personIds: ["per_camille1"] } }), "setSupplierOwners", "Camille owns Garage Nordique");
    done(await importAs(camille, `${SEED.supplier.garage},Garage Nordique,ops@garagenordique.test,BE68 5390 0754 7034`), "importSuppliers", "control: Camille updates the supplier she owns");
    const onPay = (await payableAccounts(t.db.pool, SEED.org, SEED.supplier.garage)).map((a) => squash(a.iban));
    expect(onPay, "the imported IBAN is not on Pay").not.toContain("BE68539007547034");
    expect(cell(t.rig, `SELECT count(*) FROM supplier_change WHERE supplier_id = '${SEED.supplier.garage}' AND state = 'pending' AND fields::text LIKE '%7034%'`), "it is one pending change").toBe("1");
  });

  it("FIX-D an IBAN failing only its length (BE, NL, DE), only the Belgian national check, or only mod-97 is refused", async () => {
    for (const iban of ["BE94 0019 9471 8821 1", "BE24 0019 9471 8822", "BE69 5390 0754 7034", "NL58 ABNA 0417 1643 0", "DE51 3704 0044 0532 0130 0"]) {
      refused(await call(t.rig, marc, "bankAccountsSupplier", { params: { supplierId: SEED.supplier.elec }, body: { iban, holderName: "Elec Benelux" } }), "invalid", `bank account ${iban}`);
      refused(await importAs(marc, `${SEED.supplier.elec},Elec Benelux Energie NV,,${iban}`), "invalid", `import ${iban}`);
    }
  });

  it("SEED-1 approving sch_dtiban01 approves exactly its own account; another pending account of Delvaux stays pending", async () => {
    // a pending account whose id sorts BEFORE sba_dtnew0001 in every collation, so an IBAN-blind pick always takes it
    t.rig.sql(`INSERT INTO supplier_bank_account (id, organisation_id, supplier_id, iban, holder_name, state, source)
      VALUES ('sba_aaaaaa0001', '${SEED.org}', '${SEED.supplier.delvaux}', 'BE32 0000 0000 9902', 'Delvaux', 'pending', 'bill')`);
    const added = await call(t.rig, camille, "bankAccountsSupplier", { params: { supplierId: SEED.supplier.delvaux }, body: { iban: "BE55 0000 0000 4444", holderName: "Delvaux" } });
    done(added, "bankAccountsSupplier", "another pending account of Delvaux");
    done(await call(t.rig, marc, "decideSupplierChange", { params: { changeId: "sch_dtiban01" }, body: { decision: "approve" } }), "decideSupplierChange", "Marc approves the seed's change");
    expect(cell(t.rig, `SELECT state FROM supplier_bank_account WHERE id = 'sba_dtnew0001'`), "its own account, BE34 0019 9471 8821").toBe("approved");
    expect(cell(t.rig, `SELECT state FROM supplier_bank_account WHERE id = '${idOf(added.body, "supplier_bank_account", "account")}'`), "the other pending account").toBe("pending");
    expect(cell(t.rig, `SELECT state FROM supplier_bank_account WHERE id = 'sba_aaaaaa0001'`), "the account that sorts first").toBe("pending");
    expect(cell(t.rig, `SELECT state FROM supplier_change WHERE id = '${idOf(added.body, "supplier_change", "change")}'`), "its change").toBe("pending");
  });
});
