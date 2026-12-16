import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COBALT, EMAIL, LUMEN, PER, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, laneId, movementsOf, people, seedCoding, seedLedgerField, seedOdooConnection } from "../../high-risk/v2/books/kit.js";
import type { Rig, SignedIn } from "../../high-risk/v2/books/kit.js";
import { devKey, expectCode, fingerprint, giveRoles } from "./bar-kit.js";
import { seedConnection, syncRig } from "./setup.js";

// BAR 2, rights, round 3 (plan-v2/review-svc-sync-tests.md verdict 2; accounting-sync.md section 6: manage_accounting
// is the admin's and the finance lead's; sync_accounting the finance lead's and the bookkeeper's; the accountant keeps
// read and the download choices, spine 18). A developer token needs its scope. Three cases wait on other parts and
// stay out of the green count: the bookkeeper's manage and the admin's sync (security-roles' built-in roles grant
// them), the accountant's Just download and Preview (the route table gives exportItems sync_accounting).
let rig: Rig;
let marc: SignedIn;
let sofia: SignedIn;
let yann: SignedIn;
let accountant: SignedIn;
const settings = (entityId: string) => ({ params: { entityId }, body: { rows: [{ subjectKind: "bank_movement", enabled: true, entryKind: null, accounts: null, journalId: null, dateUsed: "booking", syncCurrency: "EUR", sendFiles: false, nightly: false, billsOnApproval: false }] } });
beforeAll(async () => {
  ({ rig } = await syncRig("bar2b"));
  seedLedgerField(rig);
  ({ marc, sofia, accountant } = await people(rig));
  yann = await rig.signIn(EMAIL.yann);
  await giveRoles(rig, marc, PER.sofia, "employee", { key: "bookkeeper", entityIds: [LUMEN] });
  await giveRoles(rig, marc, PER.yann, "admin", null);
  seedOdooConnection(rig, 1, LUMEN, "2");
  seedConnection(rig, { id: laneId("con", 82), entityId: COBALT, provider: "file", remoteCompanyId: null });
  const [mv] = movementsOf(rig, COBALT, 1);
  seedCoding(rig, { n: 82, entityId: COBALT, subjectId: mv!, state: "ready" });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

describe("BAR-2b rights by role and by token scope", () => {
  it("BAR-2b1 a developer token without accounting:write is refused a report with 403 not_allowed; nothing written", { timeout: TEST_TIMEOUT_MS }, async () => {
    const readOnly = await devKey(rig, marc, ["accounting:read"]);
    const before = fingerprint(rig);
    expectCode(await callOp(rig, "reportSyncResults", { who: readOnly, body: { idempotencyKey: "r3-scope", successes: [], failures: [] } }), 403, "not_allowed", "a read-only token reports");
    expect(fingerprint(rig), "nothing written").toBe(before);
    expect((await callOp(rig, "listReadyItems", { who: readOnly })).status, "control: the same token reads").toBe(200);
  });

  it("BAR-2b2 the bookkeeper of Lumen may sync Lumen", { timeout: TEST_TIMEOUT_MS }, async () => {
    expect((await callOp(rig, "startSyncRun", { who: sofia, body: { entityIds: [LUMEN] } })).status, "Sync all by the bookkeeper").toBe(201);
  });

  it("BAR-2b3 (waits on security-roles: its bookkeeper holds every accounting-sync action) the bookkeeper may not manage the software", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = fingerprint(rig);
    expectCode(await callOp(rig, "updateSyncSettings", { who: sofia, ...settings(LUMEN) }), 403, "not_allowed", "the bookkeeper changes the sync settings");
    expect(fingerprint(rig), "nothing written").toBe(before);
  });

  it("BAR-2b4 (waits on security-roles: its admin holds every action) the admin may not sync", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = fingerprint(rig);
    expectCode(await callOp(rig, "markSynced", { who: yann, body: { itemIds: [laneId("syi", 99)], reason: "x" } }), 403, "not_allowed", "the admin marks synced");
    expect(fingerprint(rig), "nothing written").toBe(before);
  });

  it("BAR-2b5 (waits on the lead: the route table gives exportItems sync_accounting) the accountant downloads and previews, never marks synced", { timeout: TEST_TIMEOUT_MS }, async () => {
    const body = (choice: string) => ({ entityId: COBALT, subjectKind: "bank_movement", itemIds: null, allReady: true, layoutId: null, choice });
    expect((await callOp(rig, "exportItems", { who: accountant, body: body("just_download") })).status, "Just download by the accountant").toBe(200);
    expect((await callOp(rig, "exportItems", { who: accountant, body: body("preview") })).status, "Preview by the accountant").toBe(200);
    const before = fingerprint(rig);
    expectCode(await callOp(rig, "exportItems", { who: accountant, body: body("mark_as_synced") }), 403, "not_allowed", "Export and mark as synced by the accountant");
    expect(fingerprint(rig), "nothing marked").toBe(before);
  });
});
