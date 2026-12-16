/**
 * Protects docs/spec/ai-cost.md section 9, row 9 "Prompts stored":
 * "A recorded provider answer with a `content` field "Patient Dupont, room 4" leaves no row or log line holding
 * "Dupont"."
 *
 * The import reads the provider through the ai-providers adapter's recorded answer (ai-cost.md section 11). This test
 * needs that recording to carry a `content` field "Patient Dupont, room 4": the adapter owns its recordings, so the
 * recording is the area's to add (handed back in docs/lanes/tests-money-spend.md). Process output is captured for the
 * log half.
 * Fails first on: the stub (runAiImport answers 501).
 * Fails on the built service if: any table or log line holds "Dupont" after the import.
 * Positive control: the import writes usage rows (the recording was read).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { countOf, gate, group, lit, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, tablesHolding, TEST_TIMEOUT_MS } from "./kit.js";
import { connectAnthropic } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["listAiUsage", "runAiImport", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich09");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-066 AIC 9: a prompt in the provider's answer is never stored or logged", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["listAiUsage"]);
  const con = await connectAnthropic(rig, g.marc);
  const logs: string[] = [];
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    logs.push(String(chunk));
    return (write as (c: string | Uint8Array, ...r: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof process.stdout.write;
  try {
    await ok(rig, g.marc, "runAiImport", { body: { connectionId: con, from: "2026-11-17", to: "2026-11-17" } }, "the import");
  } finally {
    process.stdout.write = write;
  }
  expect(countOf(rig, `SELECT count(*) FROM ai_usage WHERE connection_id = ${lit(con)}`), "control: the import wrote usage rows").toBeGreaterThan(0);
  expect(tablesHolding(rig, "Dupont"), "tables holding the prompt").toEqual([]);
  expect(logs.filter((l) => l.includes("Dupont")), "log lines holding the prompt").toEqual([]);
});
