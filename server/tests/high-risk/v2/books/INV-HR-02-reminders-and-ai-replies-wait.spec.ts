// Protects docs/spec/receivables.md section 9, row 2: "A reminder or AI reply leaves alone".
/**
 * Row (area file): With today = 10 Dec 2026, the reminder job leaves 1 draft for AUR-2026-0042 and the sink holds 0
 * messages; `draftCollectionMessage` for Dufour adds 0 messages to the sink. INV-16: the daily job drafts a reminder
 * 7 days before the due date; nothing leaves without the tap.
 * Fails first on: the stub service (sendInvoice, listCases, draftCollectionMessage answer 501 not_built).
 * Fails on the built service if: the job or the AI draft sends instead of drafting.
 * Positive controls: the job drafted the reminder (an outside_message draft for the invoice: store of notifications.md,
 * no contract schema, an assumption listed in the handoff); the collection draft answered 200.
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, expectBuilt, expectStatus, itemsOf, lit, mailSent, movableClock, people, portDo, reviewAndSend, runAreaJobs, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["sendInvoice", "listCases", "draftCollectionMessage"]);

const clock = movableClock("2026-11-17T10:00:00+01:00");
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv02", { clock });
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-062 INV-HR-02 the reminder job and the AI collection draft only draft: the sink stays empty", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["sendInvoice", "listCases", "draftCollectionMessage"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const dufour = await arrangeCustomer(rig, marc, "Cabinet Dufour SRL");
  const inv = await arrangeDraft(rig, marc, dufour);
  expectStatus(await reviewAndSend(rig, marc, inv, "finalise_only"), 200, "finalise AUR-2026-0042 without sending");
  const before = (await mailSent(rig)).length;

  clock.set("2026-12-10T08:00:00+01:00");
  await runAreaJobs(rig, "invoices", { today: "2026-12-10", now: "2026-12-10T08:00:00+01:00" });
  const drafts = rig.sql(`SELECT id FROM outside_message WHERE subject_id = ${lit(inv)} AND state = 'draft'`);
  expect(drafts.length, "control: the job leaves 1 reminder draft").toBe(1);
  expect((await mailSent(rig)).length - before, "the reminder job sends nothing").toBe(0);

  clock.set("2026-12-20T08:00:00+01:00");
  await runAreaJobs(rig, "invoices", { today: "2026-12-20", now: "2026-12-20T08:00:00+01:00" });
  const cases = itemsOf<{ id: string; customerId?: string }>(await callOp(rig, "listCases", { who: marc }), "collections cases");
  const dufourCase = cases.find((c) => JSON.stringify(c).includes(dufour.customerId));
  expect(dufourCase, "Dufour's case is open once the invoice is overdue").toBeDefined();
  await portDo(rig, "ai", "answerWith", { subject: "Invoice AUR-2026-0042", body: "A friendly reminder." });
  expectStatus(await callOp(rig, "draftCollectionMessage", { who: marc, params: { caseId: dufourCase!.id }, body: { kind: "reminder" } }), 200, "control: the AI drafts a reply");
  expect((await mailSent(rig)).length - before, "the AI draft adds 0 messages to the sink").toBe(0);
});
