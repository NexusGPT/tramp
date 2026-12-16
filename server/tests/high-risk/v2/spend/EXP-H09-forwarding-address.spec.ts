/**
 * Protects docs/spec/expenses.md section 9, row H9 "Someone else's address files receipts":
 * "Lucas adds `marc@centre-aurore.test` as a forwarding address and never enters the code: Marc's forwarded receipt does
 * not land on Lucas's expenses. Five wrong codes lock the address."
 *
 * Forwarding addresses are notifications.md's sender addresses (`addSenderAddress`, `verifySenderAddress`), verified by
 * a six-character code that goes only to the mail sink in tests.
 * Fails first on: the stub (listSenderAddresses answers 501).
 * Fails on the built service if: the address counts as verified without its code; a sixth try with the RIGHT code after
 * five wrong ones verifies it.
 * Positive control: a second address of Lucas's own, verified with its right code at the first try, becomes verified.
 * Not covered here: an inbound mail from the address (no inbound mail seam in the contract; handed back).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, expectCode, gate, group, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["addSenderAddress", "listSenderAddresses", "verifySenderAddress"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph09");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

type Address = { id: string; email: string; verified?: boolean; state?: string };

async function codeSentTo(address: string): Promise<string> {
  const sent = [...(await rig.ports.mail.sent()), ...(await rig.ports.sender.sent())] as unknown as Array<Record<string, unknown>>;
  const mine = sent.filter((m) => JSON.stringify(m).toLowerCase().includes(address.toLowerCase()));
  const code = mine.map((m) => JSON.stringify(m).match(/\b[A-Z0-9]{6}\b/)?.[0]).filter(Boolean).pop();
  expect(code, `a six-character code was sent to ${address} (mail sink)`).toBeDefined();
  return code!;
}

const verified = (a: Address | undefined) => a?.verified === true || a?.state === "verified";

GATE.it("TESTS-MONEY-SPEND-009 EXP H9: an address added without its code never files receipts, and five wrong codes lock it", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lucas = await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  await requireServed(rig, lucas, ["listSenderAddresses"]);

  const own = await ok<Address>(rig, lucas, "addSenderAddress", { body: { email: "lucas.home@tramp-hr.example" } }, "Lucas adds his own second address");
  await ok(rig, lucas, "verifySenderAddress", { params: { senderAddressId: own.id }, body: { code: await codeSentTo("lucas.home@tramp-hr.example") } }, "control: the right code verifies it");

  const marcs = await ok<Address>(rig, lucas, "addSenderAddress", { body: { email: "marc@centre-aurore.test" } }, "Lucas adds Marc's address");
  const rightCode = await codeSentTo("marc@centre-aurore.test");
  const list1 = await ok<{ items: Address[] }>(rig, lucas, "listSenderAddresses", {}, "list Lucas's addresses");
  expect(verified(list1.items.find((a) => a.id === own.id)), "control: the address with its code is verified").toBe(true);
  expect(verified(list1.items.find((a) => a.id === marcs.id)), "Marc's address without its code is not verified").toBe(false);

  for (let i = 1; i <= 5; i++) {
    const wrong = await call(rig, lucas, "verifySenderAddress", { params: { senderAddressId: marcs.id }, body: { code: i % 2 ? "ZZZZZ1" : "ZZZZZ2" } });
    expectCode(wrong, "invalid", `wrong code ${i}`);
  }
  const sixth = await call(rig, lucas, "verifySenderAddress", { params: { senderAddressId: marcs.id }, body: { code: rightCode } });
  expectCode(sixth, "not_allowed", "after five wrong codes, the right code on the locked address");
  const list2 = await ok<{ items: Address[] }>(rig, lucas, "listSenderAddresses", {}, "list Lucas's addresses again");
  expect(verified(list2.items.find((a) => a.id === marcs.id)), "Marc's address stays unverified").toBe(false);
});
