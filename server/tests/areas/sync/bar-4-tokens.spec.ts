import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COBALT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, laneId, people, routeOf, seedCoding, movementsOf } from "../../high-risk/v2/books/kit.js";
import type { Rig, SignedIn } from "../../high-risk/v2/books/kit.js";
import { devKey, expectCode, fingerprint, twoOrganisations } from "./bar-kit.js";
import type { Org } from "./bar-kit.js";
import { seedConnection, syncRig } from "./setup.js";

// BAR 4, tokens and links (plan-v2/batch-c-brief.md): a forged, expired, revoked, replayed or another organisation's
// developer token is refused on the accounting interface; a forged export link is refused.
let rig: Rig;
let a: Org;
let b: Org;
let keyA: SignedIn;
let keyB: SignedIn;
let marc: SignedIn;
const report = (who: SignedIn, key: string, id: string, remoteId = "account.move,778") =>
  callOp(rig, "reportSyncResults", { who, body: { idempotencyKey: key, successes: [{ id, remoteId, remoteLink: null }], failures: [] } });
const bearer = (token: string): SignedIn => ({ token, personId: "per_forged0001", me: {} as SignedIn["me"] });
beforeAll(async () => {
  ({ rig } = await syncRig("bar4"));
  let bOwner: SignedIn;
  ({ a, b, bOwner } = await twoOrganisations(rig));
  ({ marc } = await people(rig));
  const scope = routeOf("reportSyncResults").scope;
  keyA = await devKey(rig, marc, scope ? [scope] : []);
  keyB = await devKey(rig, bOwner, scope ? [scope] : []);
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

describe("BAR-4 tokens and links", () => {
  it("BAR-4a no token, a forged token and another organisation's token are refused; nothing is written", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = fingerprint(rig);
    expectCode(await callOp(rig, "reportSyncResults", { body: { idempotencyKey: "k0", successes: [], failures: [] } }), 401, "signed_out", "no token");
    expectCode(await report(bearer(`tramp_org_tok_${"f".repeat(40)}`), "k1", a.item), 401, "signed_out", "a forged token");
    expectCode(await report(keyB, "k2", a.item), 404, "not_found", "organisation B's token on A's item");
    expectCode(await report(keyA, "k3", b.item), 404, "not_found", "A's token on B's item");
    expect(fingerprint(rig), "nothing written").toBe(before);
  });

  it("BAR-4b a replayed report has one effect; the SAME key with other content answers conflict; another key naming another software id too", { timeout: TEST_TIMEOUT_MS }, async () => {
    const first = await report(keyA, "k-replay", a.item);
    expect(first.status, first.text.slice(0, 200)).toBe(200);
    expect(rig.sql(`SELECT state, remote_id FROM sync_item WHERE id = '${a.item}'`)[0], "the item is synced as the software said").toEqual(["synced", "account.move,778"]);
    const before = fingerprint(rig, { events: false });
    const again = await report(keyA, "k-replay", a.item);
    expect(again.status).toBe(200);
    expect((again.body as { replayed: boolean }).replayed, "the replay is recognised").toBe(true);
    expect(fingerprint(rig, { events: false }), "the replay changes no record (the core logs the call itself)").toBe(before);
    expectCode(await report(keyA, "k-replay", a.item, "account.move,999"), 409, "conflict", "the same key with another entry (accounting-sync.md: key reused with other content)");
    expectCode(await report(keyA, "k-other", a.item, "account.move,999"), 409, "conflict", "another key, another software id for a synced item");
    expect(fingerprint(rig, { events: false }), "neither refused report writes").toBe(before);
  });

  it("BAR-4e a failure report never turns a synced item back to failed: 409 conflict, the item stays synced", { timeout: TEST_TIMEOUT_MS }, async () => {
    expect(rig.sql(`SELECT state FROM sync_item WHERE id = '${a.item}'`)[0]?.[0], "control: synced by BAR-4b").toBe("synced");
    const before = fingerprint(rig, { events: false });
    const r = await callOp(rig, "reportSyncResults", { who: keyA, body: { idempotencyKey: "k-fail", successes: [], failures: [{ id: a.item, message: "deleted by hand" }] } });
    expectCode(r, 409, "conflict", "a failure for a synced item");
    expect(fingerprint(rig, { events: false }), "nothing written").toBe(before);
  });

  it("BAR-4c an expired token and a revoked token are refused", { timeout: TEST_TIMEOUT_MS }, async () => {
    const hash = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
    rig.sql(`UPDATE dev_token SET expires_at = '2026-11-01T00:00:00+01:00' WHERE token_sha256 = '${hash(keyA.token)}'`);
    expectCode(await report(keyA, "k4", a.item), 401, "signed_out", "an expired token");
    rig.sql(`UPDATE dev_token SET revoked_at = '2026-11-16T00:00:00+01:00', expires_at = NULL WHERE token_sha256 = '${hash(keyB.token)}'`);
    expectCode(await report(keyB, "k5", b.item), 401, "signed_out", "a revoked token");
  });

  it("BAR-4d a forged export link is refused; control: the link as signed opens", { timeout: TEST_TIMEOUT_MS }, async () => {
    seedConnection(rig, { id: laneId("con", 44), entityId: COBALT, provider: "file", remoteCompanyId: null });
    const [mv] = movementsOf(rig, COBALT, 1);
    seedCoding(rig, { n: 440, entityId: COBALT, subjectId: mv!, state: "ready" });
    const exp = await callOp(rig, "exportItems", { who: marc, body: { entityId: COBALT, subjectKind: "bank_movement", itemIds: null, allReady: true, layoutId: null, choice: "just_download" } });
    expect(exp.status, exp.text.slice(0, 200)).toBe(200);
    const path = (exp.body as { file: { url: string } }).file.url.replace(/^https?:\/\/[^/]+/, "");
    expect((await rig.call("GET", path)).status, "control: the signed link opens").toBe(200);
    const forged = path.replace(/([?&]s=)([^&]+)/, (_m, k: string, sig: string) => `${k}${sig.slice(0, -2)}${sig.endsWith("AA") ? "BB" : "AA"}`);
    expectCode(await rig.call("GET", forged), 403, "not_allowed", "a forged signature");
    const otherKey = path.replace(/\/files\/[^?]+/, `/files/${b.entity}/exports/${b.export}.csv`);
    expectCode(await rig.call("GET", otherKey), 403, "not_allowed", "the signature of one file on another file's key");
  });
});
