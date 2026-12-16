import { afterAll, beforeAll, expect, it } from "vitest";
import {
  AURORE, MV_GARAGE, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, laneId, people, runAreaJobs, seedCoding, seedLedgerField, seedOdooConnection, seedStore, seedV2,
  syncItemsOf,
} from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";
import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { NEUTRAL_PDF, syncRig } from "./setup.js";

// docs/spec/accounting-sync.md section 3, SYNC-04 (P1). Check that can fail: "The Garage Nordique entry in Odoo carries
// the PDF and the reference 'tramp mv_…'".
let rig: Rig;
let software: FakeAccountingPort;
beforeAll(async () => {
  ({ rig, software } = await syncRig("p104"));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

it("SYNC-04 the Garage Nordique entry carries the PDF and the reference 'tramp mv_gn20261017'", { timeout: TEST_TIMEOUT_MS }, async () => {
  seedLedgerField(rig);
  const con = seedOdooConnection(rig, 1, AURORE, "1");
  seedV2(rig, "sync_setting", {
    id: laneId("sset", 1), organisationId: ORG, entityId: AURORE, subjectKind: "bank_movement", enabled: true, entryKind: "journal_entry", accounts: null, journalId: null,
    dateUsed: "booking", syncCurrency: "EUR", sendFiles: true, nightly: false, billsOnApproval: false,
  });
  const doc = laneId("doc", 1);
  const key = `${AURORE}/${doc}/garage-receipt.pdf`;
  await rig.ports.files.put({ key, bytes: NEUTRAL_PDF, contentType: "application/pdf" });
  seedStore(rig, "document", { id: doc, entityId: AURORE, fileKey: key, fileName: "garage-receipt.pdf", contentType: "application/pdf", source: "mailbox", read: null, createdBy: null, createdAt: "2026-10-18T09:00:00+02:00" });
  seedStore(rig, "pair", { id: laneId("pair", 1), entityId: AURORE, movementId: MV_GARAGE, documentId: doc, rule: "seeded by the sync tests", state: "sure", confirmedBy: null, confirmedAt: null, createdAt: "2026-10-18T09:00:00+02:00" });
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "ready" });
  const { marc } = await people(rig);

  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Marc taps Sync all");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });

  const garage = (await software.syncEntries()).filter((e) => e.reference.includes(MV_GARAGE));
  expect(garage.length, "one entry for the subject").toBe(1);
  expect(garage[0]!.reference, "the reference names the tramp payment").toBe(`tramp ${MV_GARAGE}`);
  expect(garage[0]!.files, "the entry carries the PDF").toEqual([{ fileName: "garage-receipt.pdf", contentType: "application/pdf", size: NEUTRAL_PDF.byteLength }]);
  expect(garage[0]!.connectionId, "in Aurore's company").toBe(con);
  expect(garage[0]!.lines.map((l) => [l.amount, l.accountRef]), "the coded line: 1731.40 on 6120").toEqual([["1731.40", "6120"]]);
  expect(garage[0]!.partnerName, "the supplier in the header").toMatch(/Garage Nordique/);
  const item = syncItemsOf(rig, MV_GARAGE)[0]!;
  expect(item.state, "the item is synced").toBe("synced");
  expect(rig.sql(`SELECT remote_id FROM sync_item WHERE id = '${item.id}'`)[0]?.[0], "with the software's id").toBe(garage[0]!.remoteId);
  expect(rig.sql(`SELECT state, synced_how, sync_ref FROM coding WHERE id = '${laneId("cod", 1)}'`)[0], "the coding is synced by the port").toEqual(["synced", "port", garage[0]!.remoteId]);
});
