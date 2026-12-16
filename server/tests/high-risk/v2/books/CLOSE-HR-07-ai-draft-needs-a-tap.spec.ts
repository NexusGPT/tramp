// Protects docs/spec/month-end-close.md section 9, row 7: "A drafted AI entry is booked with no person".
/**
 * Row (area file): A proposal from `POST /v1/journal-drafts` with no tap: no `sync_item` `synced` and no port call
 * recorded. Spine 9: AI never books an entry alone.
 * Fails first on: the stub service (draftJournalEntry, postJournalEntry answer 501 not_built).
 * Fails on the built service if: the draft is queued for sync when it is made, or a job posts drafts.
 * Positive control: Marc's tap (postJournalEntry) then makes one push: the sink and the sync log count it.
 * Drives and reads: the AI port's fake (answerWith) and the accounting port's sink: handbacks until they exist.
 */
import { expect } from "vitest";
import { AURORE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, portDo, portLog, runAreaJobs, seedOdooConnection, seedSyncSetting, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["draftJournalEntry", "postJournalEntry"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close07");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-047 CLOSE-HR-07 an AI-drafted journal entry is never booked before a person taps Post", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["draftJournalEntry", "postJournalEntry"]);
  const con = seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "own_transfer", true);
  const { marc } = await people(rig);
  await portDo(rig, "ai", "answerWith", { lines: [{ account: "6130", debit: 150000 }, { account: "4890", credit: 150000 }], memo: "October rent accrual" });
  const callsTo = async () => (await portLog<{ connectionId?: string }>(rig, "accounting")).filter((c) => c.connectionId === con).length;

  const draft = await callOp(rig, "draftJournalEntry", { who: marc, body: { entityId: AURORE, instruction: "Accrue the October rent of €1,500.00" } });
  expectStatus(draft, 200, "Marc asks for a draft");
  const draftId = (draft.body as { id: string }).id;
  for (const now of ["2026-11-17T12:00:00+01:00", "2026-11-18T00:00:00+01:00"]) {
    for (const area of ["sync", "close"]) await runAreaJobs(rig, area, { today: now.slice(0, 10), now }).catch((e) => console.log(`${area} jobs: ${String(e)}`));
  }
  expect(await callsTo(), "no call reaches the software before the tap").toBe(0);
  expect(rig.sql(`SELECT state FROM sync_item WHERE subject_type = 'journal_entry' AND state IN ('queued', 'synced')`), "no journal entry is queued or synced").toEqual([]);

  expectStatus(await callOp(rig, "postJournalEntry", { who: marc, params: { draftId }, body: { lines: (draft.body as { lines?: unknown }).lines ?? [] } }), 200, "control: Marc taps Post");
  await runAreaJobs(rig, "sync", { today: "2026-11-18", now: "2026-11-18T09:00:00+01:00" }).catch((e) => console.log(`sync jobs: ${String(e)}`));
  expect(await callsTo(), "control: the tap books it once").toBe(1);
});
