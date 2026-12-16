/**
 * Protects docs/spec/expenses.md section 9, row H3 "A receipt reveals another employee's payment":
 * "Lucas forwards a €120.00 receipt that matches Sophie's movement: it attaches to Sophie's expense, Sophie gets the
 * notice, and Lucas's answer holds no name, date or id of Sophie's payment."
 *
 * Lucas sends the receipt through the upload of missing receipts (`uploadManyReceipts`, `files[]`); the rig's reader
 * reads it as €120.00 at Brasserie du Parc on 12 Nov 2026, which matches Sophie's card movement of that day.
 * Fails first on: the stub (uploadManyReceipts answers 501).
 * Fails on the built service if: the receipt does not attach to Sophie's payment; Sophie gets no notice; Lucas's answer
 * names Sophie, her payment's date, the movement id or the expense id.
 * Positive controls: Lucas's upload is accepted (201); the receipt is paired with Sophie's movement.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { money, readValues } from "../../rig.js";
import { countOf, expenseRow, gate, group, insert, lit, ok, person, requireServed, RIG_TIMEOUT_MS, seedMovement, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["getExpense", "listMissingItems", "uploadManyReceipts"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph03", { fixtures: { "tms-receipt-120": readValues({ supplier: "Brasserie du Parc", total: money(12000), date: "2026-11-12" }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-003 EXP H3: a receipt Lucas sends lands on Sophie's €120.00 payment, and Lucas learns nothing of it", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lucas = await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  const sophie = await person(rig, g.marc, "Sophie Lambert", "member", [g.aurore]);
  const mv = seedMovement(rig, 3, { entityId: g.aurore, date: "2026-11-12", direction: "out", cents: 12000, counterparty: "Brasserie du Parc" });
  const expense = expenseRow(3, g.org, mv, sophie.personId);

  await requireServed(rig, lucas, ["getExpense", "listMissingItems"]);
  const [expId] = insert(rig, expense);
  const noticesBefore = countOf(rig, `SELECT count(*) FROM notice WHERE recipient_person_id = ${lit(sophie.personId)}`);

  const file = { fileName: "receipt.jpg", contentType: "image/jpeg", contentBase64: Buffer.from("tramp-high-risk-fixture:tms-receipt-120", "utf8").toString("base64") };
  const answer = await rig.call("POST", "/v1/expenses/missing/upload", { token: lucas.token, body: { files: [file] } });
  expect(answer.status, `control: Lucas's upload is accepted, the service answered ${answer.status} ${answer.text.slice(0, 300)}`).toBe(201);

  expect(countOf(rig, `SELECT count(*) FROM pair WHERE movement_id = ${lit(mv)}`), "the receipt is paired with Sophie's movement").toBeGreaterThan(0);
  expect(countOf(rig, `SELECT count(*) FROM notice WHERE recipient_person_id = ${lit(sophie.personId)}`), "Sophie gets a notice").toBeGreaterThan(noticesBefore);
  for (const secret of [sophie.personId, "Sophie", "Lambert", "2026-11-12", "12 Nov", mv, expId!]) {
    expect(answer.text.includes(secret), `Lucas's answer holds ${secret}`).toBe(false);
  }
  const sophiesView = await ok<{ id: string }>(rig, sophie, "getExpense", { params: { expenseId: expId! } }, "Sophie reads her expense");
  expect(sophiesView.id).toBe(expId);
});
