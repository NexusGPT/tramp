/**
 * `npx tsx seed/v2/step.ts <step id> [--check]` (server/package.json: "seed:v2:step": "tsx seed/v2/step.ts"; the
 * phone tests call it as TRAMP_SEED_V2_CMD <step id>, the web tests as TRAMP_STEP_CMD <step id>:needs).
 * Run after `seed:v2`. Adds what the step's journey needs at its start and the base seed leaves out (data/v2/steps.ts),
 * idempotently: a row whose id exists is kept, an update sets a fixed value. Then reads back every needs-first
 * record of that journey and the counts its screens show. Exit 0 only when every read holds.
 * `--check` reads back without loading. A journey with no loader (most) only has its needs read back.
 */
import { createFilesPort } from "../../src/adapters/files/index.js";
import { demoRecords } from "../data/index.js";
import { v2InV1Stores, v2Records } from "../data/v2/index.js";
import { journeyOf } from "../data/v2/needs.js";
import { NEEDS_BOOKS } from "../data/v2/needs-books.js";
import { NEEDS_SPEND } from "../data/v2/needs-spend.js";
import { stepPart } from "../data/v2/steps.js";
import { openSeedDatabase, seedEnv } from "../db.js";
import { seedFiles, storeSeedFiles } from "../files/store.js";
import { mergeInto } from "../kit.js";
import { rowsOf } from "../rows.js";
import { checkNeeds } from "./check.js";
import { parseV2, v2TableRows } from "./kit.js";
import { insertRows } from "./load.js";
import { stepValues } from "./step-check.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const stepId = args.find((a) => !a.startsWith("--"));
  const checkOnly = args.includes("--check");
  if (!stepId || args.some((a) => a.startsWith("--") && a !== "--check")) throw new Error("usage: step.ts <step id> [--check]  (e.g. CLOSE-1.2 or CLOSE-1.2:needs)");
  const journey = journeyOf(stepId);
  const base = mergeInto(demoRecords(), v2InV1Stores());
  const loader = stepPart(journey, (v2Records(base).coding ?? []).filter((c) => c.state === "ready").length);
  const env = seedEnv();
  const client = await openSeedDatabase(env);
  try {
    if (loader && !checkOnly) {
      const tables = [...rowsOf(loader.v1), ...v2TableRows(parseV2(loader.v2))].filter((t) => t.rows.length > 0);
      await client.query("BEGIN");
      try {
        let added = 0;
        for (const t of tables) added += await insertRows(client, t, true);
        for (const u of loader.updates) await client.query(u.sql, u.params);
        await client.query("COMMIT");
        console.log(`${journey}: ${added} rows offered (existing ids kept), ${loader.updates.length} updates`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
      if (loader.v1.documents.length > 0) console.log(await storeSeedFiles(env, createFilesPort(env, client), seedFiles(loader.v1)));
    } else if (!loader) {
      console.log(`${journey}: nothing to add; its needs are in the base seed`);
    }
    const needs = [...NEEDS_SPEND, ...NEEDS_BOOKS].filter((n) => journeyOf(n.step) === journey);
    const checks = [...(await checkNeeds(client, needs, new Set())), ...(await stepValues(client, journey))];
    for (const c of checks) console.log(c.ok || c.line.startsWith("FAIL") ? c.line : `FAIL ${c.line}`);
    const failed = checks.filter((c) => !c.ok).length;
    console.log(failed === 0 ? `step ${stepId} ok: ${checks.length} checks hold` : `step ${stepId} FAILED: ${failed} of ${checks.length} checks`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(`step failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
