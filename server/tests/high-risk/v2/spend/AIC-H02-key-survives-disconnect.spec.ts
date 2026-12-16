/**
 * Protects docs/spec/ai-cost.md section 9, row 2 "A key survives a disconnect":
 * "After disconnecting `con_k3anth01`, the `secret_ciphertext` of that row is null."
 *
 * Fails first on: the stub (disconnectConnection answers 501; startConnection is not served).
 * Fails on the built service if: the row still holds a ciphertext after the disconnect, or its state is not
 * `disconnected`.
 * Positive control: before the disconnect the row holds a ciphertext.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, lit, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { connectAnthropic } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["disconnectConnection", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich02");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-059 AIC 2: disconnecting the Anthropic connection empties its secret", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["disconnectConnection"]);
  const con = await connectAnthropic(rig, g.marc);
  const cipher = () => rig.sql(`SELECT secret_ciphertext IS NULL, state FROM connection WHERE id = ${lit(con)}`)[0];
  expect(cipher()?.[0], "control: the saved key is stored encrypted").toBe("f");

  await ok(rig, g.marc, "disconnectConnection", { params: { connectionId: con }, body: { confirmName: "Anthropic, group" } }, "Marc disconnects it");
  expect(cipher()?.[0], "the secret is gone").toBe("t");
  expect(cipher()?.[1], "the connection is disconnected").toBe("disconnected");
});
