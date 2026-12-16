// Protects docs/spec/month-end-close.md section 9, row 5: "A person approves their own close task".
/**
 * Row (area file): Camille marks "Petty cash count" done, then approves it in a team: `not_allowed`.
 * Fails first on: the stub service (markCloseTaskDone, approveCloseTask answer 501 not_built).
 * Fails on the built service if: the approval compares the approver to the task's approver field only, not to doneBy.
 * Positive control: another finance lead approves the task Marc marked done (200, state approved). Marc approving
 * his own done task is refused the same way as Camille.
 */
import { expect } from "vitest";
import { freshEmail } from "../../rig.js";
import { AURORE, ORG, PER, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, errorCode, expectBuilt, expectStatus, laneId, lit, people, seedV2, callOp, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["markCloseTaskDone", "approveCloseTask"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close05");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-045 CLOSE-HR-05 the person who did a close task cannot approve it: not_allowed", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["markCloseTaskDone", "approveCloseTask"]);
  const period = laneId("clp", 1);
  seedV2(rig, "close_period", { id: period, organisationId: ORG, entityId: AURORE, month: "2026-11", state: "open", source: "person", closedBy: null, closedAt: null, closeReason: null, reopenedBy: null, reopenedAt: null, reopenReason: null });
  const task = (n: number, assignee: string, approver: string) => {
    const id = laneId("ctk", n);
    seedV2(rig, "close_task", { id, organisationId: ORG, templateId: null, closePeriodId: period, title: "Petty cash count", group: "Cash", assignee, approver, dueDate: "2026-12-03", state: "todo", doneBy: null, doneAt: null, evidenceDocumentId: null, note: null, approvedBy: null, approvedAt: null, sendBackReason: null });
    return id;
  };
  const camilleTask = task(1, PER.camille, PER.camille);
  const marcTask = task(2, PER.marc, PER.marc);
  const { camille, marc } = await people(rig);
  const lead2 = await rig.invite(marc, { name: "Second Lead", email: freshEmail("lead2"), access: { role: "finance_lead", scope: { kind: "organisation" } } });
  const stateOf = (id: string) => rig.sql(`SELECT state FROM close_task WHERE id = ${lit(id)}`)[0]?.[0];

  expectStatus(await callOp(rig, "markCloseTaskDone", { who: camille, params: { taskId: camilleTask }, body: { note: "Counted €212.40" } }), 200, "Camille marks the count done");
  const own = await callOp(rig, "approveCloseTask", { who: camille, params: { taskId: camilleTask }, body: {} });
  expect(own.status, `Camille approving her own task must be 403, answered ${own.status} ${own.text.slice(0, 200)}`).toBe(403);
  expect(errorCode(own), "not_allowed").toBe("not_allowed");
  expect(stateOf(camilleTask), "the task stays done, not approved").toBe("done");

  expectStatus(await callOp(rig, "markCloseTaskDone", { who: marc, params: { taskId: marcTask }, body: { note: "Counted" } }), 200, "Marc marks his task done");
  expect(errorCode(await callOp(rig, "approveCloseTask", { who: marc, params: { taskId: marcTask }, body: {} })), "Marc approving his own task: not_allowed").toBe("not_allowed");
  expectStatus(await callOp(rig, "approveCloseTask", { who: lead2, params: { taskId: marcTask }, body: {} }), 200, "control: another finance lead approves it");
  expect(stateOf(marcTask), "control: approved").toBe("approved");
});
