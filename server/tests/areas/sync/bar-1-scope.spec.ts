import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, people } from "../../high-risk/v2/books/kit.js";
import type { Rig, SignedIn } from "../../high-risk/v2/books/kit.js";
import { AURORE, expectCode, fingerprint, twoOrganisations } from "./bar-kit.js";
import type { Org } from "./bar-kit.js";
import { syncRig } from "./setup.js";

// BAR 1, scope (plan-v2/batch-c-brief.md): every id of another organisation, or of a company outside the caller's
// invite, sent in the path AND in the body, answers 404 not_found and writes nothing, on every route of v2-sync.
let rig: Rig;
let a: Org;
let b: Org;
let marc: SignedIn;
let sofia: SignedIn;
beforeAll(async () => {
  ({ rig } = await syncRig("bar1"));
  ({ a, b } = await twoOrganisations(rig));
  ({ marc, sofia } = await people(rig));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

type Call = [string, { params?: Record<string, string>; query?: Record<string, string>; body?: unknown }];
/** Every session request of v2-sync, naming the ids of `o` in its path or its body. */
const calls = (o: Org): Call[] => [
  ["listAccountingConnections", { query: { entityId: o.entity } }],
  ["pickAccountingCompany", { params: { connectionId: o.connection }, body: { remoteCompanyId: "1" } }],
  ["refreshAccountingFields", { params: { connectionId: o.connection } }],
  ["disconnectConnection", { params: { connectionId: o.connection }, body: { confirmName: "Other Centre" } }],
  ["getSyncSettings", { params: { entityId: o.entity } }],
  ["updateSyncSettings", { params: { entityId: o.entity }, body: { rows: [{ subjectKind: "bank_movement", enabled: true, entryKind: null, accounts: null, journalId: null, dateUsed: "booking", syncCurrency: "EUR", sendFiles: true, nightly: false, billsOnApproval: false }] } }],
  ["updateSyncSettings", { params: { entityId: AURORE }, body: { rows: [{ subjectKind: "bank_movement", enabled: true, entryKind: null, accounts: { bank: o.option }, journalId: null, dateUsed: "booking", syncCurrency: "EUR", sendFiles: true, nightly: false, billsOnApproval: false }] } }],
  ["listSyncItems", { query: { entityId: o.entity } }],
  ["startSyncRun", { body: { entityIds: [o.entity] } }],
  ["startSyncRun", { body: { itemIds: [o.item] } }],
  ["getSyncRun", { params: { runId: o.run } }],
  ["retrySyncItem", { params: { itemId: o.item } }],
  ["markSynced", { body: { itemIds: [o.item], reason: "in the books" } }],
  ["markUnsynced", { params: { itemId: o.item } }],
  ["uploadChartFile", { body: { entityId: o.entity, file: { fileName: "c.csv", contentType: "text/csv", contentBase64: Buffer.from("code,name\n1,A\n").toString("base64") } } }],
  ["exportItems", { body: { entityId: o.entity, subjectKind: "bank_movement", itemIds: null, allReady: true, layoutId: null, choice: "just_download" } }],
  ["listExports", { query: { entityId: o.entity } }],
  ["resetExport", { params: { exportId: o.export } }],
  ["listExportLayouts", { query: { entityId: o.entity } }],
  ["setExportLayout", { params: { layoutId: o.layout }, body: { entityId: AURORE, name: "X", subjectKind: "bank_movement", columns: [{ name: "D", content: "date", fixedValue: null, shown: true, order: 1 }], refundsNegative: false, preset: null } }],
  ["listSftpJobs", { query: { entityId: o.entity } }],
  ["setSftpJob", { params: { jobId: o.job }, body: { entityId: AURORE, direction: "export", kind: "bank_movement", layoutId: null, folder: "/x", schedule: "daily" } }],
  ["setSftpJob", { params: { jobId: "sftp_testsyncbarnew01" }, body: { entityId: AURORE, direction: "export", kind: "bank_movement", layoutId: o.layout, folder: "/x", schedule: "daily" } }],
  ["downloadAccountingBackup", { query: { entityId: o.entity } }],
  ["mapOldValues", { body: { oldConnectionId: o.connection, newConnectionId: o.connection, pairs: [{ fieldId: o.field, oldOptionId: o.option, newOptionId: o.option }] } }],
  ["deleteFieldOptionFilterRules", { body: { ids: [o.rule] } }],
  ["createFieldOptionFilterRule", { body: { rules: [{ targetFieldId: o.field, orderedSteps: [], includeNone: false }] } }],
];

describe("BAR-1 scope", () => {
  it("BAR-1a organisation A's finance lead naming organisation B's ids gets 404 not_found on every route, and nothing is written", { timeout: TEST_TIMEOUT_MS * 3 }, async () => {
    for (const [op, c] of calls(b)) {
      const before = fingerprint(rig);
      expectCode(await callOp(rig, op, { who: marc, ...c }), 404, "not_found", `${op} with B's ids`);
      expect(fingerprint(rig), `${op}: nothing written`).toBe(before);
    }
  });

  // A path id, and a body entityId, are checked before the role (core order), so a member gets 404 even where her role
  // would refuse. Body ids the core does not know (itemIds of startSyncRun and markSynced) are checked by the use case,
  // after the role: a member gets 403 there, the same answer for any id (BAR-2 covers it). Org-level rows are hers.
  it("BAR-1b a member of Lumen naming Aurore's records gets 404 not_found, and nothing is written", { timeout: TEST_TIMEOUT_MS * 3 }, async () => {
    const skip = ["updateSyncSettings", "setExportLayout", "setSftpJob", "deleteFieldOptionFilterRules", "createFieldOptionFilterRule", "mapOldValues", "markSynced"];
    for (const [op, c] of calls(a).filter(([op, c]) => !skip.includes(op) && !(op === "startSyncRun" && (c.body as { itemIds?: unknown }).itemIds))) {
      const before = fingerprint(rig);
      expectCode(await callOp(rig, op, { who: sofia, ...c }), 404, "not_found", `${op} by Sofia with Aurore's ids`);
      expect(fingerprint(rig), `${op}: nothing written`).toBe(before);
    }
  });

  it("BAR-1c control: the same requests on organisation A's own ids are not refused as not_found", { timeout: TEST_TIMEOUT_MS * 3 }, async () => {
    for (const [op, c] of calls(a).filter(([op]) => ["listAccountingConnections", "getSyncSettings", "listSyncItems", "getSyncRun", "listExports", "listExportLayouts", "listSftpJobs"].includes(op))) {
      const r = await callOp(rig, op, { who: marc, ...c });
      expect(r.status, `${op} on A's own ids: ${r.text.slice(0, 160)}`).toBe(200);
    }
  });
});
