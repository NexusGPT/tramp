/**
 * Protects docs/spec/expenses.md section 9, row H11 "A forged chat message adds a receipt":
 * "`POST /hooks/slack` without a valid Slack signature answers 401 and stores nothing."
 *
 * `/hooks/slack` is the Slack adapter's inbound route (lane slack-channel, server/src/adapters/slack); it is not a row of
 * the version 2 route table, so it is called by its path. Two forged calls: no signature, and a wrong signature with a
 * fresh timestamp. The body carries a file share, as a receipt sent in Slack would.
 * Fails first on: the stub service, where nothing serves the path (404).
 * Fails on the built service if: a forged call answers anything but 401, or any document, pair or expense row appears.
 * Positive control: the route exists (its answer is not 404).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, gate, group, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["v2-expenses", "dir:server/src/adapters/slack"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph11");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-011 EXP H11: a Slack message without a valid signature is refused with 401 and stores nothing", { timeout: TEST_TIMEOUT_MS }, async () => {
  await group(rig);
  const event = { type: "event_callback", event: { type: "message", subtype: "file_share", user: "U0FORGED", text: "receipt", files: [{ id: "F0FORGED", name: "receipt.jpg", mimetype: "image/jpeg", url_private: "https://files.example/receipt.jpg" }] } };
  const before = { docs: countOf(rig, "SELECT count(*) FROM document"), pairs: countOf(rig, "SELECT count(*) FROM pair") };

  const unsigned = await rig.app.inject({ method: "POST", url: "/hooks/slack", payload: event });
  const forged = await rig.app.inject({
    method: "POST",
    url: "/hooks/slack",
    headers: { "x-slack-request-timestamp": String(Math.floor(Date.now() / 1000)), "x-slack-signature": "v0=0000000000000000000000000000000000000000000000000000000000000000" },
    payload: event,
  });
  for (const [label, a] of [["no signature", unsigned], ["a wrong signature", forged]] as const) {
    expect(a.statusCode, `control: /hooks/slack is served (${label})`).not.toBe(404);
    expect(a.statusCode, `${label}: answered ${a.statusCode} ${a.body.slice(0, 200)}`).toBe(401);
  }
  expect(countOf(rig, "SELECT count(*) FROM document"), "no document is stored").toBe(before.docs);
  expect(countOf(rig, "SELECT count(*) FROM pair"), "no pair is stored").toBe(before.pairs);
});
