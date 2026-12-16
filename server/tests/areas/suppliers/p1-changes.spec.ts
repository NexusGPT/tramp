/**
 * The P1 rows of docs/spec/vendors.md section 3 on requests and changes: SUP-24, SUP-28, SUP-30. One test per
 * row, named by its id, asserting the row's "Check that can fail" cell. Real service, scratch database migrated to
 * 0004 with the demo seed (setup.ts), which holds Delvaux's own pending change sch_dtiban01 (BE34 0019 9471 8821).
 * No mail leaves: the rig's mail port is the local sink.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { payableAccounts } from "../../../src/areas/suppliers/payable.js";
import { call, done, idOf, mailCount, objects, refused, SEED, signInCamille, signInMarc, SOFIA } from "../../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../../high-risk/rig.js";
import { formCode, sendForm, tapOf } from "./forms.js";
import { cell, startSupRig } from "./setup.js";
import type { SupRig } from "./setup.js";

const squash = (s: string) => s.replace(/\s+/g, "");
const SEED_CHANGE = "sch_dtiban01";
const SEED_PENDING_ACCOUNT = "sba_dtnew0001";

let t: SupRig;
let marc: SignedIn;
let camille: SignedIn;
let sofia: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "sup-p1-changes" });
  [marc, camille, sofia] = [await signInMarc(t.rig), await signInCamille(t.rig), await t.rig.signIn(SOFIA)];
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

const onPay = async (supplierId: string) => (await payableAccounts(t.db.pool, SEED.org, supplierId)).map((a) => squash(a.iban));
const stateOf = (table: string, id: string) => cell(t.rig, `SELECT state FROM ${table} WHERE id = '${id}'`);

describe("vendors.md section 3, P1 rows on requests and changes", () => {
  it("SUP-24 send without the tap token is refused; the old link says This link has expired after a resend", async () => {
    const before = await mailCount(t.rig);
    const draft = await call(t.rig, marc, "draftSupplierRequest", { params: { supplierId: SEED.supplier.delvaux }, body: { asks: ["bank_details"], entityId: SEED.aurore } });
    done(draft, "draftSupplierRequest", "the draft");
    refused(await call(t.rig, marc, "sendSupplierRequest", { params: { supplierId: SEED.supplier.delvaux }, body: { draft: draft.body } }), "not_allowed", "send without the tap");
    expect(await mailCount(t.rig), "no mail left").toBe(before);
    const first = await call(t.rig, marc, "sendSupplierRequest", { params: { supplierId: SEED.supplier.delvaux }, body: { draft: draft.body, tapToken: tapOf(draft) } });
    done(first, "sendSupplierRequest", "control: the tap sends");
    expect(await mailCount(t.rig), "control: one mail").toBe(before + 1);
    const firstToken = /supplier-form\/([A-Za-z0-9_-]{8,})/.exec(first.text)?.[1] ?? "";
    const { token } = await sendForm(t.rig, marc, ["bank_details"]);
    const old = await call(t.rig, null, "openSupplierForm", { params: { token: firstToken } });
    refused(old, "not_found", "the old link after a resend");
    expect(old.text, "the old link's words").toContain("This link has expired");
    const { code } = await formCode(t.rig, token);
    done(await call(t.rig, null, "openSupplierForm", { params: { token }, query: { code } }), "openSupplierForm", "control: the new link opens with its code");
  });

  it("SUP-28 the supplier's new IBAN is not on Pay until the change is approved; the seed's own change stays pending", async () => {
    const { token } = await sendForm(t.rig, marc, ["bank_details"]);
    const { code } = await formCode(t.rig, token);
    done(await call(t.rig, null, "answerSupplierForm", { params: { token }, body: { bankAccount: { iban: "BE32 0000 0000 9902", holderName: "Delvaux Transport & Logistique BVBA" }, code } }), "answerSupplierForm", "the supplier answers");
    expect(await onPay(SEED.supplier.delvaux), "pending: not on Pay").not.toContain("BE32000000009902");
    const profile = await call(t.rig, marc, "getSupplier", { params: { supplierId: SEED.supplier.delvaux } });
    done(profile, "getSupplier", "Marc reads Delvaux");
    expect(squash(profile.text), "nor shown as Delvaux's account").not.toContain("BE32000000009902");
    const changes = await call(t.rig, marc, "listSupplierChanges", { query: { state: "pending", supplierId: SEED.supplier.delvaux } });
    done(changes, "listSupplierChanges", "Marc lists Delvaux's pending changes");
    const changeId = objects(changes.body, (o) => typeof o.id === "string" && o.id.startsWith("sch_") && JSON.stringify(o).includes("9902"))[0]?.id;
    expect(typeof changeId, "a pending change names the form's IBAN").toBe("string");
    done(await call(t.rig, marc, "decideSupplierChange", { params: { changeId: String(changeId) }, body: { decision: "approve" } }), "decideSupplierChange", "Marc approves");
    expect(await onPay(SEED.supplier.delvaux), "control: approved, it is on Pay").toContain("BE32000000009902");
    expect(await onPay(SEED.supplier.delvaux), "the seed's BE34 0019 9471 8821 is still not on Pay").not.toContain("BE34001994718821");
    expect([stateOf("supplier_change", SEED_CHANGE), stateOf("supplier_bank_account", SEED_PENDING_ACCOUNT)], "the seed's change and account stay pending").toEqual(["pending", "pending"]);
  });

  it("SUP-30 a changed IBAN on Delvaux added by Camille needs Marc: no member approves it, Pay keeps the old account until then", async () => {
    const added = await call(t.rig, camille, "bankAccountsSupplier", { params: { supplierId: SEED.supplier.delvaux }, body: { iban: "BE55 0000 0000 4444", holderName: "Delvaux Transport & Logistique BVBA" } });
    done(added, "bankAccountsSupplier", "Camille adds an IBAN");
    const changeId = idOf(added.body, "supplier_change", "change");
    expect(await onPay(SEED.supplier.delvaux), "Pay does not offer the new IBAN").not.toContain("BE55000000004444");
    expect(await onPay(SEED.supplier.delvaux), "Pay keeps the old, bank-seen IBAN").toContain(squash(SEED.iban.delvauxOld));
    refused(await call(t.rig, camille, "decideSupplierChange", { params: { changeId }, body: { decision: "approve" } }), "not_allowed", "Camille approves her own change");
    refused(await call(t.rig, sofia, "decideSupplierChange", { params: { changeId }, body: { decision: "approve" } }), "not_allowed", "another member (Sofia) approves it");
    expect(await onPay(SEED.supplier.delvaux), "still not on Pay after both refusals").not.toContain("BE55000000004444");
    const own = await call(t.rig, marc, "bankAccountsSupplier", { params: { supplierId: SEED.supplier.garage }, body: { iban: "BE07 0000 0000 6666", holderName: "Garage Nordique" } });
    refused(await call(t.rig, marc, "decideSupplierChange", { params: { changeId: idOf(own.body, "supplier_change", "own") }, body: { decision: "approve" } }), "not_allowed", "a finance lead approves his own change");
    done(await call(t.rig, marc, "decideSupplierChange", { params: { changeId }, body: { decision: "approve" } }), "decideSupplierChange", "control: Marc approves Camille's");
    expect(stateOf("supplier_change", changeId), "approved").toBe("approved");
    expect(await onPay(SEED.supplier.delvaux), "control: approved, it is on Pay").toContain("BE55000000004444");
    expect(stateOf("supplier_change", SEED_CHANGE), "the seed's change is untouched").toBe("pending");
  });
});
