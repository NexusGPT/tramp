/**
 * Protects docs/spec/reimbursements.md section 9, row 16 "An email goes to an outside party alone":
 * "The confirmation of an emailed receipt goes only to a person of the organisation; a receipt mailed from an outside
 * address makes no draft and no reply".
 *
 * A mailed receipt reaches the service as an `intake_mail` row of extension.md (the mailbox read). Two rows are
 * written for Aurore's receipts address: one from Inès's own address, one from an outside address. The pay-back jobs
 * then run, and every mail they send is read back from the sink.
 * Fails first on: the stub (listPayBacks answers 501).
 * Fails on the built service if: any mail in the sink goes to an address outside the organisation's people, or the
 * outside mail makes a pay-back draft.
 * Positive control: Inès's mail makes her draft. The mail fixture is written straight to `intake_mail` because the
 * contract names no inbound mail seam (handed back in docs/lanes/tests-money-spend.md).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { financeLeadApproves, gate, group, insertMail, lit, mailRow, ok, person, requireServed, RIG_TIMEOUT_MS, runAreaJobs, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["listPayBacks", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("payh16");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const OUTSIDE = "billing@outside-shop.example";

GATE.it("TESTS-MONEY-SPEND-028 PAY 16: a receipt mailed from outside makes no draft and no reply; confirmations go only inside", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const ines = await person(rig, g.marc, "Inès Dubois", "member", [g.aurore]);
  await requireServed(rig, ines, ["listPayBacks"]);
  // Pay-backs are off by default (reimbursements.md section 7): Aurore switches them on, or a mailed receipt can make no draft for a reason other than its sender.
  await financeLeadApproves(rig, g);
  const rows = [mailRow(rig, 1, g.org, g.aurore, { purpose: "pay_backs", sender: ines.me.person.email, subject: "Receipt" }), mailRow(rig, 2, g.org, g.aurore, { purpose: "pay_backs", sender: OUTSIDE, subject: "Receipt" })];
  for (const r of rows) insertMail(rig, r);
  const sentBefore = (await rig.ports.mail.sent()).length;
  await runAreaJobs(rig, "pay-backs", "2026-11-17");

  const people = rig.sql(`SELECT lower(email) FROM person WHERE organisation_id = ${lit(g.org)}`).map((r) => r[0]!);
  const sent = (await rig.ports.mail.sent()).slice(sentBefore);
  expect(sent.filter((m) => !people.includes(m.to.toLowerCase())).map((m) => m.to), "mails sent outside the organisation").toEqual([]);
  expect(sent.filter((m) => m.to.toLowerCase() === OUTSIDE).length, "no reply to the outside address").toBe(0);
  const drafts = await ok<{ items: Array<{ submittedBy: string; source: string }> }>(rig, g.marc, "listPayBacks", { query: { state: "draft" } }, "list draft pay-backs");
  expect(drafts.items.filter((p) => p.source === "mail" && p.submittedBy === ines.personId).length, "control: Inès's mail made her draft").toBeGreaterThan(0);
  const outside = JSON.parse(rig.sql(`SELECT row_to_json(t)::text FROM intake_mail t WHERE id = ${lit(tid("iml", 2))}`)[0]?.[0] ?? "{}") as { made_ids?: unknown[] | null };
  expect(outside.made_ids ?? [], "the outside mail made nothing").toEqual([]);
});
