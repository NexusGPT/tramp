/**
 * Proves the matching test guards each rule (port of prototype/matching/tools/breaks.js).
 * Copies the matching rules, their test and the fixtures to a scratch folder, applies one exact break at a
 * time (or two together), runs the test there and writes _captures/domain-matching/breaks-<name>.log.
 * Nothing in the repository changes except those logs.
 * Usage (from server/): npx tsx tools/breaks.ts <scratch root folder>
 * Exit 0 when the unbroken copy is green and every broken copy is red; exit 1 otherwise.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(SERVER, "..");
const LOGS = join(REPO, "_captures", "domain-matching");
const RULES = "src/domain/matching/match.ts";

const scratchArg = process.argv[2];
if (!scratchArg) {
  console.log("usage: npx tsx tools/breaks.ts <scratch root folder>");
  process.exit(2);
}
const scratch = resolve(scratchArg);
if (scratch.startsWith(REPO + "/") || scratch === REPO) {
  console.log("the scratch folder must be outside the repository");
  process.exit(2);
}

/** The prototype's five breaks, written against the TypeScript lines. */
const BREAKS: Record<number, [string, string]> = {
  1: ["&& signal(m, only) && paidDocs.has(only.id)) {", "&& signal(m, only) && false) {"],
  2: ["if (rep) {", "if (false && rep) {"],
  3: ["if (found.length === 1 && group) {", "if (found.length >= 1 && group) {"],
  4: ["if (similar(m.name, only.name)) put(", "if (true) put("],
  5: ["<= K.AMOUNT_TOLERANCE_CENTS,", "<= K.AMOUNT_TOLERANCE_CENTS * 100,"],
};
const RUNS: [string, number[], number][] = [
  ["none", [], 0],
  ["break1", [1], 1],
  ["break2", [2], 1],
  ["break3", [3], 1],
  ["break4", [4], 1],
  ["break5", [5], 1],
  ["break1_and_2", [1, 2], 1],
];

mkdirSync(LOGS, { recursive: true });
const vitest = join(REPO, "node_modules", "vitest", "vitest.mjs");
let failures = 0;

for (const [name, ids, wantExit] of RUNS) {
  const dir = join(scratch, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "tests"), { recursive: true });
  cpSync(join(SERVER, "src", "domain", "matching"), join(dir, "src", "domain", "matching"), { recursive: true });
  cpSync(join(SERVER, "tests", "domain-matching.spec.ts"), join(dir, "tests", "domain-matching.spec.ts"));
  cpSync(join(SERVER, "tests", "fixtures", "matching"), join(dir, "tests", "fixtures", "matching"), { recursive: true });
  if (!existsSync(join(dir, "node_modules"))) symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));

  const rulesFile = join(dir, RULES);
  let src = readFileSync(rulesFile, "utf8");
  for (const id of ids) {
    const pair = BREAKS[id];
    if (!pair) throw new Error(`break ${id}: not defined`);
    const [from, to] = pair;
    const found = src.split(from).length - 1;
    if (found !== 1) throw new Error(`break ${id}: text found ${found} times in ${RULES}`);
    src = src.replace(from, to);
  }
  writeFileSync(rulesFile, src);

  const r = spawnSync(process.execPath, [vitest, "run", "--root", dir, "tests/domain-matching.spec.ts"], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, TZ: "Europe/Brussels", FORCE_COLOR: "0", NO_COLOR: "1" },
  });
  const out = `${r.stdout}${r.stderr}exit ${r.status}\n`;
  writeFileSync(join(LOGS, `breaks-${name}.log`), out);
  const summary = out.split("\n").find((l) => l.startsWith("checked")) ?? "no summary line";
  const ok = r.status === wantExit;
  if (!ok) failures++;
  // HR-09 reads this line: `<run>: exit <code>, checked <n> movements, differences <d>, false sure pairs <f>`.
  console.log(`${name}: exit ${r.status}, ${summary} (want exit ${wantExit}: ${ok ? "OK" : "WRONG"})`);
}
console.log(failures === 0 ? "BREAKS PASS" : `BREAKS FAIL (${failures} wrong)`);
process.exit(failures === 0 ? 0 : 1);
