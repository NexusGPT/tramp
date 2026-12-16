/**
 * `npm run seed:v2` (server/package.json: "seed:v2": "tsx seed/v2/index.ts"): resets the database to version 1's
 * invented demo seed of 17 Nov 2026 plus the records version 2's journeys need (docs/JOURNEYS.md "Version 2"),
 * then reads back every "needs first" record a seed row provides, by its id, and the brief's demo values.
 * Exit 0 only when every read holds. Runs only on a database of this machine (seed/db.ts), as version 1's seed.
 *
 *   --leave-out <id>              leave a record out, with every row pointing at it (repeatable)
 *   --replace-other-companies     delete organisations the seed did not create
 *   --after-v1                    the chained `npm run seed` (version 1's load, then this base): version 1's stores stay
 *                                 exactly version 1's seed (the spec people, the SD Worx payroll and every version 2 row
 *                                 pointing at them are left out; version 1's record lists are compared too), and a
 *                                 database without migration 0003 (a suite that migrates 0001 + 0002 only) gets nothing
 */
import { createFilesPort } from "../../src/adapters/files/index.js";
import { demoRecords } from "../data/index.js";
import { v2InV1Stores, v2Records, v2SideRows } from "../data/v2/index.js";
import { NEEDS_BOOKS } from "../data/v2/needs-books.js";
import { NEEDS_SPEND } from "../data/v2/needs-spend.js";
import { openSeedDatabase, seedEnv } from "../db.js";
import { seedFiles, storeSeedFiles } from "../files/store.js";
import { DEMO_TODAY, mergeInto } from "../kit.js";
import { rowsOf } from "../rows.js";
import { checkNeeds, checkV1Numbers, checkValues, waiting } from "./check.js";
import { v2TableRows } from "./kit.js";
import { leaveOut } from "./leave-out.js";
import { hasV2Tables, resetAndLoadAll } from "./load.js";

const REPLACE_OTHERS = "--replace-other-companies";
const LEAVE_OUT = "--leave-out";
const AFTER_V1 = "--after-v1";

function parseArgs(args: string[]): { replaceOthers: boolean; afterV1: boolean; leave: string[] } {
  const leave: string[] = [];
  let replaceOthers = false;
  let afterV1 = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === REPLACE_OTHERS) replaceOthers = true;
    else if (args[i] === AFTER_V1) afterV1 = true;
    else if (args[i] === LEAVE_OUT && args[i + 1]) leave.push(args[++i]!);
    else throw new Error(`unknown argument ${args[i]}; the arguments are ${REPLACE_OTHERS}, ${AFTER_V1} and ${LEAVE_OUT} <id>`);
  }
  return { replaceOthers, afterV1, leave };
}

async function main(): Promise<void> {
  const { replaceOthers, afterV1, leave } = parseArgs(process.argv.slice(2));
  const env = seedEnv();
  if (env.TRAMP_TODAY !== undefined && env.TRAMP_TODAY !== DEMO_TODAY) {
    throw new Error(`TRAMP_TODAY is ${env.TRAMP_TODAY}; the demo seed is drawn for ${DEMO_TODAY} (docs/CONSTANTS.md C3)`);
  }
  const cast = v2InV1Stores();
  const records = mergeInto(demoRecords(), cast);
  const v2 = v2Records(records);
  const castIds = Object.values(cast).flatMap((list: { id?: string }[]) => list.flatMap((r) => (r.id ? [r.id] : [])));
  const { tables, leftOut } = leaveOut([...rowsOf(records), ...v2SideRows(), ...v2TableRows(v2)], afterV1 ? [...leave, ...castIds] : leave);
  const client = await openSeedDatabase(env);
  try {
    if (!(await hasV2Tables(client, afterV1))) {
      console.log("seed v2: this database has no version 2 tables (migration 0003 not applied): nothing added");
      return;
    }
    const { emptied, loaded } = await resetAndLoadAll(client, tables, records.organisations.map((o) => o.id), replaceOthers);
    const v2Count = Object.entries(loaded).filter(([t]) => t in v2).reduce((n, [, c]) => n + c, 0);
    console.log(`emptied ${emptied} tables; loaded ${Object.values(loaded).reduce((a, b) => a + b, 0)} rows in ${Object.keys(loaded).length} tables, ${v2Count} of them version 2 rows`);
    if (afterV1) console.log(`left out the version 2 cast, ${leftOut.size} records: version 1's stores hold version 1's seed`);
    else if (leftOut.size > 0) console.log(`left out: ${[...leftOut].sort().join(", ")}`);
    console.log(await storeSeedFiles(env, createFilesPort(env, client), seedFiles(records)));
    const needs = [...NEEDS_SPEND, ...NEEDS_BOOKS];
    const byId = await checkNeeds(client, needs.filter((n) => n.from !== "step"), leftOut);
    const checks = [...byId, ...(await checkValues(client, env.TRAMP_TODAY)), ...(await checkV1Numbers(client, afterV1))];
    for (const c of checks) console.log(c.ok || c.line.startsWith("FAIL") ? c.line : `FAIL ${c.line}`);
    for (const w of waiting(needs)) console.log(w);
    const read = byId.filter((c) => !c.line.startsWith("left out")).length;
    const failed = checks.filter((c) => !c.ok).length;
    const walks = needs.filter((n) => n.from === "walk").length;
    const waits = needs.filter((n) => n.from === "missing").length;
    const steps = needs.filter((n) => n.from === "step").length;
    const tail = `${read} needs-first records read back by id, ${steps} are loaded by step.ts at their journey's start, ${waits} wait for a store with no table, ${walks} are made by the walk`;
    console.log(failed === 0 ? `seed v2 ok: ${tail} (today ${DEMO_TODAY})` : `seed v2 FAILED: ${failed} of ${checks.length} checks; ${tail}`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(`seed v2 failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
