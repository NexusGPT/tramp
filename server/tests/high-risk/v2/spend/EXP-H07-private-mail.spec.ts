/**
 * Protects docs/spec/expenses.md section 9, row H7 "tramp reads private mail":
 * "A personal mailbox link with `mo_` opt-out for `lucas.private@gmail.com`: the fake mail adapter records zero reads of
 * that address; an email with no attachment and no receipt words is never stored."
 *
 * Marc adds the opt-out (`addOptOut`); every method of the rig's mail adapter is wrapped to record its arguments; the
 * expenses jobs run (the hourly mailbox read). No stored row of the database may hold the address's mail.
 * Fails first on: the stub (listOptOuts answers 501).
 * Fails on the built service if: the opt-out is not kept; any mail adapter call after it names the address; a stored
 * intake_mail row names the address.
 * Positive control: the opt-out is listed back. Not covered here: the "no attachment, no receipt words" mail, which
 * needs a mail fixture seam the contract does not name (handed back in docs/lanes/tests-money-spend.md).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, gate, group, ok, person, requireServed, RIG_TIMEOUT_MS, runAreaJobs, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["addOptOut", "listOptOuts", "v2-expenses"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph07");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const PRIVATE = "lucas.private@gmail.com";

GATE.it("TESTS-MONEY-SPEND-007 EXP H7: an opted-out private mailbox is never read and none of its mail is stored", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["listOptOuts"]);

  await ok(rig, g.marc, "addOptOut", { body: { email: PRIVATE } }, "Marc adds the opt-out");
  const list = await ok<{ items: Array<{ email: string; id: string }> }>(rig, g.marc, "listOptOuts", {}, "list the opt-outs");
  expect(list.items.map((o) => o.email), "control: the opt-out is kept").toContain(PRIVATE);
  expect(list.items.find((o) => o.email === PRIVATE)?.id, "the opt-out id has the mo_ prefix").toMatch(/^mo_/);

  const reads: string[] = [];
  const mail = rig.ports.mail as unknown as Record<string, unknown>;
  for (const [name, fn] of Object.entries(mail)) {
    if (typeof fn !== "function" || name === "describe" || name === "sent") continue;
    mail[name] = async (...args: unknown[]) => {
      reads.push(`${name} ${JSON.stringify(args)}`);
      return (fn as (...a: unknown[]) => unknown)(...args);
    };
  }
  await runAreaJobs(rig, "expenses", "2026-11-17");

  expect(reads.filter((r) => r.toLowerCase().includes(PRIVATE)), "mail adapter calls naming the opted-out address").toEqual([]);
  expect(countOf(rig, `SELECT count(*) FROM intake_mail WHERE lower(sender) = '${PRIVATE}' OR lower(address) = '${PRIVATE}'`), "stored mail of the opted-out address").toBe(0);
});
