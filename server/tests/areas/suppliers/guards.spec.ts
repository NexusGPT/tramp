/**
 * The supplier part's guards beyond the P1 rows, on a scratch database migrated to 0004 with the demo seed:
 * - SUP-32: the payment guard offered to svc-bills-pay refuses a held supplier (HR-SUP-04's rule);
 * - SUP-25: the form's sign-in code is mailed only for a live link, and only its hash is kept;
 * - path ids resolve by THIS part's prefix only ({groupId} is shared with four other parts);
 * - SUP-21 / HR-SUP-11: a merge reads both suppliers with the caller's organisation (the use case, called directly,
 *   because the core still checks {duplicateId} against version 1's `duplicate` table: handoff "Core seams").
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSession } from "../../../src/core/index.js";
import { isSupplierPayable } from "../../../src/areas/suppliers/payable.js";
import { mergeSuppliers } from "../../../src/areas/suppliers/usecases/merge-suppliers.js";
import { call, done, idOf, mailCount, objects, refused, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { Answer, SignedIn } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../../high-risk/rig.js";
import { cell, startSupRig } from "./setup.js";
import type { SupRig } from "./setup.js";

let t: SupRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "sup-guards" });
  marc = await signInMarc(t.rig);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

const linkOf = (a: Answer) => /supplier-form\/([A-Za-z0-9_-]{8,})/.exec(a.text)?.[1] ?? "";

describe("guards of the supplier part", () => {
  it("SUP-32 isSupplierPayable refuses a held supplier, reads no other organisation, and accepts it again once released", async () => {
    done(await call(t.rig, marc, "holdSupplier", { params: { supplierId: SEED.supplier.elec }, body: { reason: "dispute on the November reading" } }), "holdSupplier", "Marc holds Elec Benelux");
    const held = await isSupplierPayable(t.db.pool, SEED.org, SEED.supplier.elec);
    expect(held.payable, "held: not payable").toBe(false);
    expect(held.reason).toContain("on hold");
    expect(await isSupplierPayable(t.db.pool, "org_zz0000other", SEED.supplier.elec)).toEqual({ payable: false, reason: "no such supplier in this organisation" });
    done(await call(t.rig, marc, "releaseSupplier", { params: { supplierId: SEED.supplier.elec } }), "releaseSupplier", "Marc releases it");
    expect((await isSupplierPayable(t.db.pool, SEED.org, SEED.supplier.elec)).payable, "control: released, payable").toBe(true);
  });

  it("SUP-25 the form code is mailed for a live link only, and only its hash is kept", async () => {
    const draft = await call(t.rig, marc, "draftSupplierRequest", { params: { supplierId: SEED.supplier.delvaux }, body: { asks: ["bank_details"], entityId: SEED.aurore } });
    const tap = objects(draft.body, (o) => typeof o.tapToken === "string")[0]?.tapToken;
    const sent = await call(t.rig, marc, "sendSupplierRequest", { params: { supplierId: SEED.supplier.delvaux }, body: { draft: draft.body, tapToken: tap } });
    done(sent, "sendSupplierRequest", "the request with its link");
    const before = await mailCount(t.rig);
    refused(await call(t.rig, null, "supplierFormCode", { params: { token: "zz-unknown-form-token-0000" } }), "not_found", "an unknown link");
    expect(await mailCount(t.rig), "no code for an unknown link").toBe(before);
    done(await call(t.rig, null, "supplierFormCode", { params: { token: linkOf(sent) } }), "supplierFormCode", "the supplier asks for its code");
    expect(await mailCount(t.rig), "one code mail").toBe(before + 1);
    const hash = cell(t.rig, `SELECT code_sha256 FROM supplier_form WHERE outside_message_id = '${idOf(sent.body, "prefix:req", "request")}'`);
    expect(hash, "a sha256 hash is kept, never the code").toMatch(/^[0-9a-f]{64}$/);
  });

  it("PFX-1 a {groupId} of this part resolves by its prefix; an id of another prefix answers not_found", async () => {
    const made = await call(t.rig, marc, "createSupplierGroup", { body: { name: "Software", operator: "category", value: "Software" } });
    done(made, "createSupplierGroup", "Marc adds a group");
    const groupId = idOf(made.body, "prefix:sgr", "group");
    done(await call(t.rig, marc, "updateSupplierGroup", { params: { groupId }, body: { name: "Software tools" } }), "updateSupplierGroup", "control: its own prefix");
    refused(await call(t.rig, marc, "updateSupplierGroup", { params: { groupId: "zzz_0000000000" }, body: { name: "x" } }), "not_found", "another prefix");
  });

  it("SUP-21 a merge into another organisation's supplier answers not_found and moves nothing; a dry run counts", async () => {
    const created = await call(t.rig, marc, "createSupplier", { body: { name: "Delvaux Transport & Logistique", email: "facturatie@delvaux-transport.example" } });
    done(created, "createSupplier", "a near-duplicate of Delvaux");
    const dupId = cell(t.rig, `SELECT id FROM supplier_duplicate WHERE first_supplier_id = '${SEED.supplier.delvaux}' AND state = 'open' LIMIT 1`);
    const loaded = await loadSession(t.db, cell(t.rig, `SELECT id FROM person WHERE email = 'marc@centres-example.test'`));
    if (loaded === null) throw new Error("no session for Marc");
    const d = { db: t.db, session: loaded.session, ports: t.rig.ports, env: t.rig.env };
    const bills = () => cell(t.rig, `SELECT count(*) FROM bill WHERE supplier_id = 'sup_teamcarr1'`);
    const before = bills();
    await expect(mergeSuppliers(d, dupId, { primaryId: "sup_teamcarr1", dryRun: false })).rejects.toMatchObject({ code: "not_found" });
    expect(bills(), "nothing moved").toBe(before);
    const dry = await mergeSuppliers(d, dupId, { primaryId: SEED.supplier.delvaux, dryRun: true });
    expect(dry.keep, "control: a dry run into Delvaux").toBe(SEED.supplier.delvaux);
  });
});
