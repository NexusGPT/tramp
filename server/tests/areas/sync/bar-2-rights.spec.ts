import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LUMEN, PER, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, laneId, people, seedOdooConnection, seedSyncItem, firstMovementOf } from "../../high-risk/v2/books/kit.js";
import type { Rig, SignedIn } from "../../high-risk/v2/books/kit.js";
import { expectCode, fingerprint } from "./bar-kit.js";
import { syncRig } from "./setup.js";

// BAR 2, rights (plan-v2/batch-c-brief.md; accounting-sync.md section 6): manage_accounting is the admin's and the
// finance lead's, sync_accounting the finance lead's and the bookkeeper's; a member and an accountant are refused (the
// accountant reads). A person on hold is refused; a right removed is refused at the next call.
let rig: Rig;
let who: { marc: SignedIn; sofia: SignedIn; accountant: SignedIn };
let con: string;
let item: string;
beforeAll(async () => {
  ({ rig } = await syncRig("bar2"));
  con = seedOdooConnection(rig, 2, LUMEN, "2");
  item = seedSyncItem(rig, { n: 2, subjectId: firstMovementOf(rig, LUMEN), connectionId: con, state: "failed", cents: 4500 });
  const p = await people(rig);
  who = { marc: p.marc, sofia: p.sofia, accountant: p.accountant };
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

type Call = [string, { params?: Record<string, string>; query?: Record<string, string>; body?: unknown }];
/** One request of each right the spec restricts, on Lumen's own records (so scope never decides). */
const writes = (): Call[] => [
  ["pickAccountingCompany", { params: { connectionId: con }, body: { remoteCompanyId: "2" } }],
  ["refreshAccountingFields", { params: { connectionId: con } }],
  ["updateSyncSettings", { params: { entityId: LUMEN }, body: { rows: [{ subjectKind: "bank_movement", enabled: true, entryKind: null, accounts: null, journalId: null, dateUsed: "booking", syncCurrency: "EUR", sendFiles: true, nightly: true, billsOnApproval: false }] } }],
  ["startSyncRun", { body: { entityIds: [LUMEN] } }],
  ["retrySyncItem", { params: { itemId: item } }],
  ["markSynced", { body: { itemIds: [item], reason: "booked by hand" } }],
  ["disconnectConnection", { params: { connectionId: con }, body: { confirmName: "Centre Lumen" } }],
  ["uploadChartFile", { body: { entityId: LUMEN, file: { fileName: "c.csv", contentType: "text/csv", contentBase64: Buffer.from("code,name\n1,A\n").toString("base64") } } }],
  ["setExportLayout", { params: { layoutId: laneId("xly", 77) }, body: { entityId: LUMEN, name: "X", subjectKind: "bank_movement", columns: [{ name: "D", content: "date", fixedValue: null, shown: true, order: 1 }], refundsNegative: false, preset: null } }],
  ["downloadAccountingBackup", { query: { entityId: LUMEN } }],
];

describe("BAR-2 rights", () => {
  for (const role of ["sofia", "accountant"] as const) {
    it(`BAR-2a the ${role === "sofia" ? "member" : "accountant"} is refused every manage and sync request with 403 not_allowed, and nothing is written`, { timeout: TEST_TIMEOUT_MS * 2 }, async () => {
      for (const [op, c] of writes()) {
        const before = fingerprint(rig);
        expectCode(await callOp(rig, op, { who: who[role], ...c }), 403, "not_allowed", `${op} by ${role}`);
        expect(fingerprint(rig), `${op}: nothing written`).toBe(before);
      }
    });
  }

  it("BAR-2b the accountant still reads (spine 18); control: the finance lead may sync", { timeout: TEST_TIMEOUT_MS }, async () => {
    expect((await callOp(rig, "listSyncItems", { who: who.accountant, query: { entityId: LUMEN } })).status, "the accountant reads the sync log").toBe(200);
    expect((await callOp(rig, "markSynced", { who: who.marc, body: { itemIds: [item], reason: "booked by hand" } })).status, "control: Marc marks it").toBe(200);
  });

  it("BAR-2c a finance lead put on hold is refused at the next call; a finance lead made member is refused at the next call", { timeout: TEST_TIMEOUT_MS }, async () => {
    const settings = writes()[2]!;
    expect((await callOp(rig, settings[0], { who: who.marc, ...settings[1] })).status, "control: Marc may change the settings").toBe(200);
    rig.sql(`UPDATE person SET role = 'member' WHERE id = '${PER.marc}'`);
    const before = fingerprint(rig);
    expectCode(await callOp(rig, settings[0], { who: who.marc, ...settings[1] }), 403, "not_allowed", "Marc as a member");
    expect(fingerprint(rig), "nothing written").toBe(before);
    rig.sql(`UPDATE person SET role = 'finance_lead', status = 'on_hold' WHERE id = '${PER.marc}'`);
    expectCode(await callOp(rig, settings[0], { who: who.marc, ...settings[1] }), 403, "not_allowed", "Marc on hold");
    expect(fingerprint(rig), "nothing written on hold").toBe(before);
    rig.sql(`UPDATE person SET status = 'active' WHERE id = '${PER.marc}'`);
  });
});
