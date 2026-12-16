/**
 * Risk "Matching rules" (docs/BUILD-PLAN.md "How each risk is proven", last row; PRD test plan: "The matching
 * rules keep their own test: 73 invented movements with known answers and one invented case per rule, so a
 * broken rule fails the test"). The 73 invented movements must give 73 of 73 known answers and 0 wrong sure
 * matches; each of 5 deliberately broken rules must turn the test red.
 *
 * Black box over what lane domain-matching delivers (docs/lane-dag.json): the fixtures in
 * server/tests/fixtures/matching/ and the break tool server/tools/breaks.ts, ported unchanged from
 * prototype/matching/tools/breaks.js: `tsx tools/breaks.ts <scratch root>` runs the matching test on the
 * committed rules ("none") and on each break, and prints one line per run:
 *   `<run>: exit <code>, checked <n> movements, differences <d>, false sure pairs <f>`
 * Fails first on: no fixtures, no break tool (wave 0).
 * Fails on the built rules if: the committed rules miss one known answer or make one wrong sure pair; a break
 * leaves its run green (the test no longer guards that rule).
 * Positive control: the fixture files hold 73 movements and 73 known answers; the "none" run reports 73 checked.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { SERVER_DIR } from "./rig.js";

const FIXTURES = join(SERVER_DIR, "tests", "fixtures", "matching");
const TOOL = join(SERVER_DIR, "tools", "breaks.ts");
const BREAKS = ["break1", "break2", "break3", "break4", "break5"];

it("HR-09 the 73 invented movements give 73 of 73 known answers with 0 wrong sure pairs, and each of the 5 broken rules turns the test red", { timeout: 300_000 }, () => {
  const movementsFile = join(FIXTURES, "movements.json");
  const expectedFile = join(FIXTURES, "expected.json");
  expect(existsSync(movementsFile), `fixtures: ${movementsFile}`).toBe(true);
  expect(existsSync(expectedFile), `fixtures: ${expectedFile}`).toBe(true);
  const movements = JSON.parse(readFileSync(movementsFile, "utf8")) as Array<{ id: string }>;
  const expected = JSON.parse(readFileSync(expectedFile, "utf8")) as Record<string, unknown>;
  expect(movements.length, "73 invented movements").toBe(73);
  expect(Object.keys(expected).length, "73 known answers").toBe(73);
  expect(movements.filter((m) => !(m.id in expected)).map((m) => m.id), "every movement has its known answer").toEqual([]);

  expect(existsSync(TOOL), `the break tool: ${TOOL}`).toBe(true);
  const scratch = mkdtempSync(join(tmpdir(), "hr-matching-"));
  const r = spawnSync("npx", ["tsx", TOOL, scratch], { cwd: SERVER_DIR, encoding: "utf8", timeout: 280_000 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  expect(r.status, `the break tool ran:\n${out}`).toBe(0);
  const line = (run: string) => out.split("\n").find((l) => l.startsWith(`${run}: exit `));
  const parse = (run: string) => {
    const m = /^\S+: exit (\d+), checked (\d+) movements, differences (\d+), false sure pairs (\d+)/.exec(line(run) ?? "");
    return m ? { exit: Number(m[1]), checked: Number(m[2]), differences: Number(m[3]), falseSure: Number(m[4]) } : null;
  };

  const none = parse("none");
  expect(none, `the committed rules' line:\n${out}`).not.toBeNull();
  expect(none!.checked, "control: 73 movements checked").toBe(73);
  expect(none!.differences, "73 of 73 known answers").toBe(0);
  expect(none!.falseSure, "0 wrong sure pairs").toBe(0);
  expect(none!.exit, "the committed rules pass").toBe(0);
  for (const b of BREAKS) {
    const p = parse(b);
    expect.soft(p, `${b}: its line is printed`).not.toBeNull();
    expect.soft(p?.exit, `${b}: the broken rule turns the test red`).toBe(1);
    expect.soft(p?.checked, `${b}: the run checked all 73 (a red from a crash is no proof)`).toBe(73);
    expect.soft((p?.differences ?? 0) + (p?.falseSure ?? 0), `${b}: at least one answer goes wrong`).toBeGreaterThan(0);
  }
});
