/**
 * `npm run seed` (docs/CONTRACT.md JR3, TRAMP_SEED_CMD): resets the database to the invented demo seed of
 * 17 Nov 2026, then reads it back and checks the drawn numbers. Exit 0 only when every check holds.
 *
 * Three organisations: the group of the drawn screens (Centre Aurore, Lumen, Cobalt), a team company and a
 * one-person company (server/seed/data/). No bank, mailbox or person is real: every IBAN fails mod-97 and every
 * name is either the approved example data's or prefixed TEST. The seed sends nothing and calls nothing outside
 * the database and its file store; it runs only on a database of this machine (seed/db.ts), and refuses a
 * database holding an organisation it did not create unless run as `npm run seed -- --replace-other-companies`.
 * Placeholder files (server/seed/files/) are written at every document, bill and request file key.
 */
import { Access, entitiesInScope, PersonStatus } from "@tramp/contracts";
import { createFilesPort } from "../src/adapters/files/index.js";
import { checkChase } from "./check/chase.js";
import { checkMatching } from "./check/matching.js";
import { checkNumbers } from "./check/numbers.js";
import { checkRecords } from "./check/records.js";
import { printChecks } from "./check/report.js";
import { demoRecords } from "./data/index.js";
import { CAMILLE } from "./data/group.js";
import { openSeedDatabase, seedEnv } from "./db.js";
import { checkSeedFiles, seedFiles, storeSeedFiles } from "./files/store.js";
import { DEMO_TODAY } from "./kit.js";
import { resetAndLoad } from "./load.js";
import { rowsOf } from "./rows.js";

const REPLACE_OTHERS = "--replace-other-companies";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== REPLACE_OTHERS);
  if (unknown.length > 0) throw new Error(`unknown argument ${unknown.join(" ")}; the only one is ${REPLACE_OTHERS}`);
  const env = seedEnv();
  if (env.TRAMP_TODAY !== undefined && env.TRAMP_TODAY !== DEMO_TODAY) {
    throw new Error(`TRAMP_TODAY is ${env.TRAMP_TODAY}; the demo seed is drawn for ${DEMO_TODAY} (docs/CONSTANTS.md C3)`);
  }
  const records = demoRecords();
  const client = await openSeedDatabase(env);
  try {
    const { emptied, loaded } = await resetAndLoad(client, rowsOf(records), records.organisations.map((o) => o.id), args.includes(REPLACE_OTHERS));
    console.log(`emptied ${emptied.length} tables; loaded ${Object.entries(loaded).map(([t, n]) => `${t} ${n}`).join(", ")}`);
    const files = createFilesPort(env, client);
    const fileList = seedFiles(records);
    console.log(await storeSeedFiles(env, files, fileList));

    // Camille's scope through the contract's ONE function, from the rows as loaded (never from the seed's lists).
    const people = await client.query<{ id: string; organisation_id: string; status: string; role: string; whole: boolean; links: string[] }>(
      `SELECT p.id, p.organisation_id, p.status, p.role, p.whole_organisation AS whole, ARRAY(SELECT entity_id FROM person_entity pe WHERE pe.person_id = p.id ORDER BY entity_id) AS links FROM person p WHERE p.id = $1`, [CAMILLE]);
    const entities = await client.query<{ id: string; organisation_id: string }>(`SELECT id, organisation_id FROM entity`);
    const c = people.rows[0];
    if (!c) throw new Error(`the loaded database has no ${CAMILLE}`);
    const access = Access.parse({ role: c.role, scope: c.whole ? { kind: "organisation" } : { kind: "entities", entityIds: c.links } });
    const scope = entitiesInScope(
      { id: c.id, organisationId: c.organisation_id, status: PersonStatus.parse(c.status), access },
      entities.rows.map((e) => ({ id: e.id, organisationId: e.organisation_id })),
    );
    const checks = [
      ...(await checkRecords(client, DEMO_TODAY)),
      ...(await checkNumbers(client, scope, DEMO_TODAY)),
      ...(await checkChase(client, DEMO_TODAY)),
      ...(await checkMatching(client)),
      ...(await checkSeedFiles(env, files, fileList)),
    ];
    const ok = printChecks(checks);
    console.log(ok ? `seed ok: ${checks.length} checks hold (today ${DEMO_TODAY})` : `seed FAILED: ${checks.filter((x) => !x.ok).length} of ${checks.length} checks`);
    if (!ok) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(`seed failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
