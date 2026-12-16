/**
 * Protects docs/spec/expenses.md section 9, row H8 "A client's name leaks":
 * "An attendee "Client: <company>, Jean Dupont" is never sent to the AI port when no AI key is set; a developer token
 * scoped to Lumen reads no Cobalt attendee."
 *
 * The company of the row is replaced by an invented one ("Acme Chemicals"): the repository is public and holds no
 * real company name (docs/CONSTRAINTS.md). Every call of the contract's ai port is recorded while Lucas adds the
 * attendee, puts it on his expense and asks for memo suggestions. The rig has no AI key.
 * Fails first on: the stub (listAttendees answers 501).
 * Fails on the built service if: any AI port call holds "Jean Dupont" or the company.
 * Positive control: the attendee is kept and listed back for Lucas.
 * Not covered here: the developer-token half, which needs a scoped token the contract cannot mint without the
 * developer part (handed back in docs/lanes/tests-money-spend.md).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expenseRow, gate, group, insert, ok, person, recordPort, requireServed, RIG_TIMEOUT_MS, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["addAttendee", "getExpense", "listAttendees", "listMemoSuggestions", "updateExpense"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph08");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-008 EXP H8: a client attendee never reaches the AI port when no AI key is set", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lucas = await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  const mv = seedMovement(rig, 11, { entityId: g.aurore, date: "2026-11-14", direction: "out", cents: 14250, counterparty: "Brasserie du Parc" });
  const expense = expenseRow(9, g.org, mv, lucas.personId);

  await requireServed(rig, lucas, ["listAttendees", "getExpense"]);
  const [expId] = insert(rig, expense);
  const aiCalls = recordPort("ai", "propose");

  const added = await ok<{ id: string }>(rig, lucas, "addAttendee", { body: { name: "Jean Dupont", kind: "client", company: "Acme Chemicals", email: null } }, "Lucas adds the client attendee");
  const list = await ok<{ items: Array<{ id: string; name: string }> }>(rig, lucas, "listAttendees", {}, "Lucas lists attendees");
  expect(list.items.map((a) => a.id), "control: the attendee is kept").toContain(added.id);
  await ok(rig, lucas, "updateExpense", { params: { expenseId: expId! }, body: { memo: "Lunch with a client", attendeeIds: [added.id] } }, "Lucas puts the attendee on his lunch");
  await ok(rig, lucas, "listMemoSuggestions", { query: { expenseId: expId! } }, "Lucas asks for memo suggestions (the answer is read: a crash here fails)");

  const sent = JSON.stringify(aiCalls);
  expect(sent.includes("Jean Dupont"), "the AI port received the attendee's name").toBe(false);
  expect(sent.includes("Acme Chemicals"), "the AI port received the client's company").toBe(false);
});
