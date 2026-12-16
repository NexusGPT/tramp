/**
 * Scope and roles of the supplier routes (independent read, promises 4 and 5): another organisation's supplier,
 * change, account and contact ids answer not_found on every route that takes them, and nothing changes; a member
 * neither holds nor releases. Every refusal is asserted with its exact status and word (never passes on a 500). The
 * supplier form takes no record id, only its link token (tested in form-code.spec.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, done, money, refused, SEED, signInCamille, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../../high-risk/rig.js";
import { cell, startSupRig } from "./setup.js";
import type { SupRig } from "./setup.js";

const OTHER = { supplier: "sup_teamcarr1", change: "sch_zzother001", account: "sba_zzother001", contact: "spc_zzother001" };

let t: SupRig;
let marc: SignedIn;
let camille: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "sup-scope" });
  [marc, camille] = [await signInMarc(t.rig), await signInCamille(t.rig)];
  const org = cell(t.rig, `SELECT organisation_id FROM supplier WHERE id = '${OTHER.supplier}'`);
  t.rig.sql(`INSERT INTO supplier_change (id, organisation_id, supplier_id, kind, fields, source, requested_by, state)
    VALUES ('${OTHER.change}', '${org}', '${OTHER.supplier}', 'edit', '[{"field":"iban","old":null,"new":"BE55 0000 0000 4444"}]', 'bill', NULL, 'pending')`);
  t.rig.sql(`INSERT INTO supplier_bank_account (id, organisation_id, supplier_id, iban, holder_name, state, source)
    VALUES ('${OTHER.account}', '${org}', '${OTHER.supplier}', 'BE55 0000 0000 4444', 'Lambert', 'pending', 'bill')`);
  t.rig.sql(`INSERT INTO supplier_contact (id, organisation_id, supplier_id, name, email, is_default, source, confirmed)
    VALUES ('${OTHER.contact}', '${org}', '${OTHER.supplier}', 'Lambert', 'facturatie@transports-lambert.example', true, 'person', true)`);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

describe("scope and roles of the supplier routes", () => {
  it("SCOPE-1 another organisation's supplier, change, account and contact answer not_found everywhere, and nothing changes", async () => {
    const s = { supplierId: OTHER.supplier };
    const d = { supplierId: SEED.supplier.delvaux };
    const tries: Array<[string, Parameters<typeof call>[3]]> = [
      ["getSupplier", { params: s }],
      ["editSupplier", { params: s, body: { name: "Taken" } }],
      ["deleteSupplier", { params: s }],
      ["holdSupplier", { params: s, body: { reason: "x" } }],
      ["listBankAccounts", { params: s }],
      ["bankAccountsSupplier", { params: s, body: { iban: "BE68 5390 0754 7034" } }],
      ["archiveBankAccount", { params: { ...s, accountId: OTHER.account } }],
      ["archiveBankAccount", { params: { ...d, accountId: OTHER.account } }],
      ["listContacts", { params: s }],
      ["updateContact", { params: { ...d, contactId: OTHER.contact }, body: { name: "Taken" } }],
      ["deleteContact", { params: { ...d, contactId: OTHER.contact } }],
      ["getSupplierChange", { params: { changeId: OTHER.change } }],
      ["decideSupplierChange", { params: { changeId: OTHER.change }, body: { decision: "approve" } }],
      ["listSupplierChanges", { query: { supplierId: OTHER.supplier } }],
      ["draftSupplierRequest", { params: s, body: { asks: ["bank_details"], entityId: SEED.aurore } }],
      ["createContract", { body: { entityId: SEED.aurore, supplierId: OTHER.supplier, name: "x", amount: money(100), startsOn: "2026-01-01" } }],
    ];
    for (const [op, input] of tries) refused(await call(t.rig, marc, op, input), "not_found", `${op} on another organisation's record`);
    const states = cell(t.rig, `SELECT (SELECT state FROM supplier_change WHERE id = '${OTHER.change}') || ',' || (SELECT state FROM supplier_bank_account WHERE id = '${OTHER.account}')
      || ',' || (SELECT name FROM supplier_contact WHERE id = '${OTHER.contact}') || ',' || (SELECT name FROM supplier WHERE id = '${OTHER.supplier}')`);
    expect(states, "nothing of the other organisation changed").toBe("pending,pending,Lambert,TEST Transports Lambert BV");
  });

  it("ROLE-1 a member neither holds nor releases a supplier; a finance lead does", async () => {
    refused(await call(t.rig, camille, "holdSupplier", { params: { supplierId: SEED.supplier.delvaux }, body: { reason: "x" } }), "not_allowed", "Camille holds Delvaux");
    expect(cell(t.rig, `SELECT status FROM supplier WHERE id = '${SEED.supplier.delvaux}'`), "not held").toBe("active");
    done(await call(t.rig, marc, "holdSupplier", { params: { supplierId: SEED.supplier.delvaux }, body: { reason: "x" } }), "holdSupplier", "control: Marc holds it");
    refused(await call(t.rig, camille, "releaseSupplier", { params: { supplierId: SEED.supplier.delvaux } }), "not_allowed", "Camille releases it");
    expect(cell(t.rig, `SELECT status FROM supplier WHERE id = '${SEED.supplier.delvaux}'`), "still held").toBe("on_hold");
    done(await call(t.rig, marc, "releaseSupplier", { params: { supplierId: SEED.supplier.delvaux } }), "releaseSupplier", "control: Marc releases it");
  });
});
