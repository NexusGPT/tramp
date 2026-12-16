/**
 * Holds around the approvals engine and a release with nothing recorded (third independent read,
 * plan-v2/review-svc-suppliers-tests-3.md, promise 5, and the rule of docs/CORE-SEAMS-V2.md, master 5376ecb2):
 * - HOLD-4 a hold placed WHILE the engine decides a new supplier stays when the engine answers `approved`;
 * - HOLD-5 rejecting a held supplier's creation keeps it held; release then makes it inactive, not payable;
 * - HOLD-6 a release with no recorded earlier status must name it (active or inactive): without it 400 `invalid`
 *   naming `status`, never a guess; the named status is restored;
 * - HOLD-7 a status named while one IS recorded is ignored: the recorded one decides (fourth read).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isSupplierPayable } from "../../../src/areas/suppliers/payable.js";
import { call, done, idOf, person, refused, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import { RIG_TIMEOUT_MS } from "../../high-risk/rig.js";
import { pendingSupplier } from "./holds-kit.js";
import { cell, startSupRig } from "./setup.js";
import type { SupRig } from "./setup.js";

let t: SupRig;
let marc: SignedIn;
let fiona: SignedIn;
beforeAll(async () => {
  t = await startSupRig({ name: "sup-holds-two" });
  marc = await signInMarc(t.rig);
  fiona = await person(t.rig, marc, "Fiona Lead", "finance_lead", "organisation");
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close());

const statusOf = (id: string) => cell(t.rig, `SELECT status FROM supplier WHERE id = '${id}'`);
const payable = async (id: string) => String((await isSupplierPayable(t.db.pool, SEED.org, id)).payable);
const hold = async (id: string) => done(await call(t.rig, marc, "holdSupplier", { params: { supplierId: id }, body: { reason: "check" } }), "holdSupplier", `hold ${id}`);
const release = (id: string, body: Record<string, unknown> = {}) => call(t.rig, marc, "releaseSupplier", { params: { supplierId: id }, body });

describe("holds around the approvals engine, and a release with nothing recorded", () => {
  it("HOLD-4 a hold placed while the approvals engine decides stays when the engine answers approved", async () => {
    const made = await pendingSupplier(t.rig, marc, "Held During Submit SRL", async (input) => {
      // the engine takes its time: meanwhile a finance lead holds the new supplier through the real route
      await hold(cell(t.rig, `SELECT supplier_id FROM supplier_change WHERE id = '${input.subjectId}'`));
      return { flowId: "aflw_holdstest04", state: "approved" };
    });
    expect([made.status, statusOf(made.id), await payable(made.id)], "still held, not payable").toEqual(["on_hold", "on_hold", "false"]);
    expect(cell(t.rig, `SELECT state FROM supplier_change WHERE id = '${made.changeId}'`), "the creation is approved").toBe("approved");
    done(await release(made.id), "releaseSupplier", "Marc releases it");
    expect([statusOf(made.id), await payable(made.id)], "approved while held, so active after release").toEqual(["active", "true"]);
  });

  it("HOLD-5 rejecting a held supplier's creation keeps it held; release then makes it inactive, not payable", async () => {
    const made = await pendingSupplier(t.rig, marc, "Rejected While Held SRL");
    await hold(made.id);
    done(await call(t.rig, fiona, "decideSupplierChange", { params: { changeId: made.changeId }, body: { decision: "reject" } }), "decideSupplierChange", "Fiona rejects the creation");
    expect([statusOf(made.id), await payable(made.id)], "still held").toEqual(["on_hold", "false"]);
    done(await release(made.id), "releaseSupplier", "Marc releases it");
    expect([statusOf(made.id), await payable(made.id)], "inactive, not payable").toEqual(["inactive", "false"]);
  });

  it("HOLD-6 a release with nothing recorded must name the status to restore; the named one is restored", async () => {
    const plain = async (name: string) => {
      const id = idOf((await call(t.rig, marc, "createSupplier", { body: { name } })).body, "prefix:sup", "supplier");
      t.rig.sql(`UPDATE supplier SET status = 'on_hold', held_at = now() WHERE id = '${id}'`); // a hold written outside the hold route
      return id;
    };
    const a = await plain("Unnamed Release SRL");
    const none = await release(a);
    refused(none, "invalid", "release naming no status");
    expect(none.text, "the refusal names the field").toContain("/status");
    refused(await release(a, { status: "on_hold" }), "invalid", "a status that is not active or inactive");
    expect([statusOf(a), await payable(a)], "still held, not payable").toEqual(["on_hold", "false"]);
    done(await release(a, { status: "inactive" }), "releaseSupplier", "release naming inactive");
    expect([statusOf(a), await payable(a)], "inactive, not payable").toEqual(["inactive", "false"]);
    const b = await plain("Named Active SRL");
    done(await release(b, { status: "active" }), "releaseSupplier", "release naming active");
    expect([statusOf(b), await payable(b)], "control: active, payable").toEqual(["active", "true"]);
  });

  it("HOLD-7 a release naming active while a status is recorded keeps the recorded one: still pending, not payable", async () => {
    const made = await pendingSupplier(t.rig, marc, "Named Over Recorded SRL");
    await hold(made.id);
    done(await release(made.id, { status: "active" }), "releaseSupplier", "Marc releases it naming active");
    expect([statusOf(made.id), await payable(made.id)], "the recorded pending (its creation still waits), not payable").toEqual(["pending", "false"]);
  });
});
