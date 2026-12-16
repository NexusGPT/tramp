/**
 * Protects docs/spec/ai-cost.md section 9, row 1 "A provider admin key leaks":
 * "`GET /v1/connections` for Marc after saving Anthropic key `sk-ant-admin-TEST0001` returns no field holding
 * "TEST0001", and the log of that request holds none."
 *
 * Besides the answer, every table of the scratch database is searched for the text, and the service's log lines of
 * the two requests are read (Fastify's logger, captured from the process output for the test's duration).
 * Fails first on: the stub service, where nothing serves `/v1/connections` (404).
 * Fails on the built service if: the save answer, the list answer, any stored row or any log line holds "TEST0001".
 * Positive control: the list holds the Anthropic connection (its id).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { expectStatus, gate, group, RIG_TIMEOUT_MS, startSpendRig, tablesHolding, TEST_TIMEOUT_MS } from "./kit.js";
import { connectAnthropic } from "./aicost.js";
import type { Rig } from "./kit.js";

const GATE = gate(["v2-ai-cost", "v2-security-roles"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("aich01");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-058 AIC 1: a saved Anthropic admin key never comes back in an answer, a row or a log line", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const logs: string[] = [];
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    logs.push(String(chunk));
    return (write as (c: string | Uint8Array, ...r: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof process.stdout.write;
  try {
    const list0 = await rig.call("GET", "/v1/connections", { token: g.marc.token });
    expect(list0.status, `control: /v1/connections is served (${list0.status})`).not.toBe(404);
    const con = await connectAnthropic(rig, g.marc);
    const list = await rig.call("GET", "/v1/connections", { token: g.marc.token });
    expectStatus(list, 200, "Marc lists the connections");
    expect(list.text.includes(con), "control: the list holds the Anthropic connection").toBe(true);
    expect(list.text.includes("TEST0001"), "the list holds the key").toBe(false);
  } finally {
    process.stdout.write = write;
  }
  expect(logs.filter((l) => l.includes("TEST0001")), "log lines holding the key").toEqual([]);
  expect(tablesHolding(rig, "TEST0001"), "tables holding the key in clear").toEqual([]);
});
