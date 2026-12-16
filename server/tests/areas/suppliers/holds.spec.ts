/**
 * Holds, creation and the form lock, on a service clock the test moves (second independent read,
 * plan-v2/review-svc-suppliers-tests-2.md, promises 1, 3 and 5 and the two storage findings):
 * - HOLD-1 the latest of two holds on one day decides the release, even when the clock goes back (as after midnight
 *   under the demo date);
 * - HOLD-2 approving a held supplier's creation change never lifts the hold;
 * - HOLD-3 release never makes an inactive supplier payable; with nothing recorded it needs the status named;
 * - CREATE-1 accounts given at creation are not payable until a finance lead other than their requester approves;
 * - LOCK-1 the form's lock lasts 15 minutes (C14), then a new code is sent.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isSupplierPayable, payableAccounts } from "../../../src/areas/suppliers/payable.js";
import { call, done, idOf, person, refused, SEED, signInCamille, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../../high-risk/rig.js";
import { formCode, sendForm } from "./forms.js";
import { pendingSupplier as basePending } from "./holds-kit.js";
import { cell, startSupRig } from "./setup.js";
import type { SupRig } from "./setup.js";

let now = "2026-11-17T09:00:00+01:00";
const clock = { today: () => now.slice(0, 10), now: () => now };
let t: SupRig;
let marc: SignedIn;
let fiona: SignedIn;
let camille: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "sup-holds", clock });
  marc = await signInMarc(t.rig);
  camille = await signInCamille(t.rig);
  fiona = await person(t.rig, marc, "Fiona Lead", "finance_lead", "organisation");
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

const statusOf = (id: string) => cell(t.rig, `SELECT status FROM supplier WHERE id = '${id}'`);
const payable = async (id: string) => (await isSupplierPayable(t.db.pool, SEED.org, id)).payable;
const hold = async (id: string) => done(await call(t.rig, marc, "holdSupplier", { params: { supplierId: id }, body: { reason: "check" } }), "holdSupplier", `hold ${id}`);
const release = (id: string) => call(t.rig, marc, "releaseSupplier", { params: { supplierId: id } });
const decide = (changeId: string, decision: "approve" | "reject") => call(t.rig, fiona, "decideSupplierChange", { params: { changeId }, body: { decision } });

/** A supplier made by Marc under a New supplier policy: `pending`, with its creation change (holds-kit.ts). */
const pendingSupplier = (name: string) => basePending(t.rig, marc, name);

describe("holds, creation and the form lock", () => {
  it("HOLD-1 the latest of two holds on one day decides the release, even when the clock goes back", async () => {
    now = "2026-11-17T18:00:00+01:00";
    await hold(SEED.supplier.papeterie);
    done(await release(SEED.supplier.papeterie), "releaseSupplier", "first release");
    t.rig.sql(`UPDATE supplier SET status = 'pending' WHERE id = '${SEED.supplier.papeterie}'`);
    now = "2026-11-17T09:00:00+01:00";
    await hold(SEED.supplier.papeterie);
    done(await release(SEED.supplier.papeterie), "releaseSupplier", "second release");
    expect(statusOf(SEED.supplier.papeterie), "the second hold's earlier status").toBe("pending");
    expect(await payable(SEED.supplier.papeterie), "not payable").toBe(false);
  });

  it("HOLD-2 approving a held supplier's creation change keeps the hold; release then makes it active", async () => {
    const s = await pendingSupplier("Held Pending SRL");
    await hold(s.id);
    done(await decide(s.changeId, "approve"), "decideSupplierChange", "Fiona approves the creation");
    expect(statusOf(s.id), "still held").toBe("on_hold");
    expect(await payable(s.id), "held: not payable").toBe(false);
    done(await release(s.id), "releaseSupplier", "Marc releases it");
    expect(statusOf(s.id), "approved while held, so active").toBe("active");
  });

  it("HOLD-3 release never makes an inactive supplier payable; with nothing recorded it needs the status named", async () => {
    const rejected = await pendingSupplier("Rejected Held SRL");
    done(await decide(rejected.changeId, "reject"), "decideSupplierChange", "Fiona rejects the creation");
    await hold(rejected.id);
    done(await release(rejected.id), "releaseSupplier", "release the held inactive supplier");
    expect([statusOf(rejected.id), String(await payable(rejected.id))], "inactive, not payable").toEqual(["inactive", "false"]);
    const silent = await pendingSupplier("Rejected Silent Hold SRL");
    done(await decide(silent.changeId, "reject"), "decideSupplierChange", "Fiona rejects the creation");
    t.rig.sql(`UPDATE supplier SET status = 'on_hold', held_at = now() WHERE id = '${silent.id}'`);
    done(await release(silent.id), "releaseSupplier", "release a hold that left no row");
    expect([statusOf(silent.id), String(await payable(silent.id))], "inactive, not payable").toEqual(["inactive", "false"]);
    const plain = idOf((await call(t.rig, marc, "createSupplier", { body: { name: "Unknown Before SRL" } })).body, "prefix:sup", "supplier");
    t.rig.sql(`UPDATE supplier SET status = 'on_hold', held_at = now() WHERE id = '${plain}'`);
    refused(await release(plain), "invalid", "release with no record of the earlier status, naming none");
    expect([statusOf(plain), String(await payable(plain))], "still held, not payable").toEqual(["on_hold", "false"]);
  });

  it("CREATE-1 accounts given at creation are not payable until a finance lead other than their requester approves", async () => {
    const onPay = async (id: string) => (await payableAccounts(t.db.pool, SEED.org, id)).map((a) => a.iban.replace(/\s+/g, ""));
    const byCamille = await call(t.rig, camille, "createSupplier", { body: { name: "Accounts Member SRL", accounts: [{ iban: "BE68 5390 0754 7034" }] } });
    done(byCamille, "createSupplier", "Camille creates a supplier with an account");
    const member = idOf(byCamille.body, "prefix:sup", "supplier");
    expect([await onPay(member), cell(t.rig, `SELECT known_ibans FROM supplier WHERE id = '${member}'`)], "nothing payable, nothing known").toEqual([[], "{}"]);
    const byMarc = await call(t.rig, marc, "createSupplier", { body: { name: "Accounts Lead SRL", accounts: [{ iban: "BE55 0000 0000 4444" }] } });
    const lead = idOf(byMarc.body, "prefix:sup", "supplier");
    const changeId = cell(t.rig, `SELECT id FROM supplier_change WHERE supplier_id = '${lead}' AND fields::text LIKE '%4444%'`);
    expect(await onPay(lead), "not payable at creation").toEqual([]);
    refused(await call(t.rig, marc, "decideSupplierChange", { params: { changeId }, body: { decision: "approve" } }), "not_allowed", "Marc approves his own account");
    done(await decide(changeId, "approve"), "decideSupplierChange", "Fiona approves it");
    expect(await onPay(lead), "control: approved, it is on Pay").toEqual(["BE55000000004444"]);
  });

  it("LOCK-1 the form's lock lasts 15 minutes; then a new code is sent and opens the form", async () => {
    now = "2026-11-17T10:00:00+01:00";
    const { token } = await sendForm(t.rig, marc, ["bank_details"]);
    const { code } = await formCode(t.rig, token);
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
    for (let i = 0; i < 5; i++) refused(await call(t.rig, null, "openSupplierForm", { params: { token }, query: { code: wrong } }), "not_allowed", `wrong code ${i + 1}`);
    now = "2026-11-17T10:14:00+01:00";
    refused(await call(t.rig, null, "supplierFormCode", { params: { token } }), "not_allowed", "a code 14 minutes into the lock");
    now = "2026-11-17T10:16:00+01:00";
    const fresh = await formCode(t.rig, token);
    done(await call(t.rig, null, "openSupplierForm", { params: { token }, query: { code: fresh.code } }), "openSupplierForm", "after the lock, the new code opens the form");
  });
});
