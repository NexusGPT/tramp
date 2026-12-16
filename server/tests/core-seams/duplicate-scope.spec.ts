/**
 * core-seams-v3 item 4 (HR-SUP-11, docs/lanes/svc-suppliers.md "Core seams still open" 1): a {duplicateId} of the
 * supplier duplicate store (sdu_) is proven by the resolver of its prefix, never against version 1's `duplicate`
 * table; another organisation's duplicate answers 404; a version 1 duplicate id keeps version 1's check.
 * The real service on a scratch database at 0004 with the demo seed (needs TRAMP_DATABASE_URL).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, done, objects, refused, SEED, signInMarc } from "../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../high-risk/rig.js";
import { startSupRig } from "../areas/suppliers/setup.js";
import type { SupRig } from "../areas/suppliers/setup.js";

let t: SupRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "cs3-dup-scope" });
  marc = await signInMarc(t.rig);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

describe("CS3-DUP {duplicateId} by its prefix", () => {
  it("a supplier duplicate of the caller's organisation is served; another organisation's answers 404 and changes nothing", async () => {
    done(await call(t.rig, marc, "createSupplier", { body: { name: "Delvaux Transport & Logistique", email: "facturatie@delvaux-transport.example" } }), "createSupplier", "a near-duplicate of Delvaux");
    const list = await call(t.rig, marc, "listSupplierDuplicates", { query: { state: "open" } });
    const mine = objects(list.body, (o) => typeof o.id === "string" && JSON.stringify(o).includes(SEED.supplier.delvaux))[0]?.id as string;
    expect(mine, "the near-duplicate is listed").toMatch(/^sdu_/);
    t.rig.sql(`INSERT INTO supplier_duplicate (id, organisation_id, first_supplier_id, second_supplier_id, state) VALUES ('sdu_otherorg01', 'org_team00001', NULL, 'sup_teamcarr1', 'open')`);
    refused(await call(t.rig, marc, "ignoreSupplierDuplicate", { params: { duplicateId: "sdu_otherorg01" } }), "not_found", "another organisation's duplicate");
    expect(t.rig.sql(`SELECT state FROM supplier_duplicate WHERE id = 'sdu_otherorg01'`), "untouched").toEqual([["open"]]);
    refused(await call(t.rig, marc, "ignoreSupplierDuplicate", { params: { duplicateId: "sdu_nosuchone1" } }), "not_found", "no such duplicate");
    const ignored = await call(t.rig, marc, "ignoreSupplierDuplicate", { params: { duplicateId: mine } });
    expect(ignored.status, `Marc ignores his own duplicate: ${ignored.text.slice(0, 200)}`).toBe(200);
  });

  it("version 1's duplicate route still proves a dup_ id against its own table: a dup_ id it does not hold is 404 (fail closed)", async () => {
    const r = await t.rig.call("POST", "/v1/duplicates/dup_nosuchone01/decision", { token: marc.token, body: { verdict: "two_purchases" } });
    expect(r.status, r.text.slice(0, 200)).toBe(404);
  });
});
