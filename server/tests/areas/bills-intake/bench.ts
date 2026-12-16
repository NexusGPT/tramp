/**
 * The test bench of lane svc-bills-intake: the REAL service (buildApp, the real route files, the real core) over a
 * throwaway Postgres this bench starts and stops, migrated with 0001 + 0002 + 0003 and (when `withStores`, master's
 * shape) 0004, the version 1 extensions that hold bill-pay.md section 5's columns, then loaded with the demo seed (today 2026-11-17: Groupe Aurore, Camille member of Aurore, Marc finance lead).
 * Ports are buildPorts(env)'s own (sink sender, disk files in a temporary folder) except the reader, which answers
 * test files (bytes starting `bills-fixture:`) with stated values and counts every call it gets.
 * Adapted from svc-intake's bench (tests/areas/intake/harness.ts on its branch).
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReadValues } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../../src/app.js";
import { openDatabase, openSessionFor } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import type { Ports } from "../../../src/ports/index.js";
import { buildPorts } from "../../../src/ports/build.js";
import { makeClock } from "../../../src/ports/clock.js";
import { readEnv } from "../../../src/ports/env.js";
import { describe } from "vitest";
import { postgresAvailable, startLocalPostgres } from "../../fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "../../fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../../../", import.meta.url));
export const PEOPLE = ["camille", "marc", "sofia", "accountant"] as const;
export type Who = (typeof PEOPLE)[number];

export const eur = (cents: number) => ({ cents, currency: "EUR" as const });
export const values = (v: Partial<ReadValues>): ReadValues => ({
  supplier: null, invoiceNumber: null, total: null, vat: null, date: null, dueOn: null, reference: null, iban: null,
  confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0.99 }, ...v,
});
/** A neutral test file: its bytes name the fixture the reader answers. */
export const fixtureBytes = (key: string) => new Uint8Array(Buffer.from(`bills-fixture:${key}`));

export interface Bench {
  app: FastifyInstance;
  db: CoreDatabase;
  ports: Ports;
  /** How many times the reader port was asked (an e-invoice must not reach it). */
  readerCalls(): number;
  call(who: Who | "nobody", method: string, url: string, body?: unknown): Promise<{ status: number; body: unknown; text: string }>;
  rows(text: string, v?: unknown[]): Promise<Array<Record<string, unknown>>>;
  close(): Promise<void>;
}

export async function startBench(name: string, opts: { withStores: boolean; reads: Record<string, ReadValues>; env?: Record<string, string> }): Promise<Bench> {
  const pg: LocalPostgres = await startLocalPostgres();
  pg.createDatabase(name);
  for (const f of ["0001_stores.sql", "0002_service_records.sql", "0003_v2_records.sql"]) pg.psqlFile(name, join(SERVER, "migrations", f));
  if (opts.withStores) pg.psqlFile(name, join(SERVER, "migrations", "0004_v1_extensions.sql"));
  const filesDir = mkdtempSync(join(tmpdir(), "tramp-bills-files-"));
  const settings = { TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url(name), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: filesDir, ...opts.env };
  // Master's shape: `npm run seed` (version 1, then the version 2 rows: Aurore's bills address, DT-2026-118's alert).
  const seedArgs = opts.withStores ? ["run", "-s", "seed"] : ["exec", "--", "tsx", "seed/index.ts"];
  const seeded = spawnSync("npm", seedArgs, { cwd: SERVER, env: { ...process.env, ...settings }, encoding: "utf8", timeout: 180_000 });
  if (seeded.status !== 0) throw new Error(`seed failed (${seeded.status}): ${seeded.stdout}${seeded.stderr}`);
  const env = readEnv(settings);
  const db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
  const tokens: Partial<Record<Who, string>> = {};
  for (const who of PEOPLE) {
    const email = who === "accountant" ? "accountant@fiduciaire-example.test" : `${who}@centres-example.test`;
    const s = await openSessionFor(db, makeClock(env), { email, name: who });
    if (s === null) throw new Error(`no session for ${who}`);
    tokens[who] = s.token;
  }
  const real = buildPorts(env);
  let calls = 0;
  const reader = {
    describe: () => real.reader.describe(),
    read: async (input: Parameters<typeof real.reader.read>[0]) => {
      calls += 1;
      const text = Buffer.from(input.bytes).toString("utf8");
      if (!text.startsWith("bills-fixture:")) return real.reader.read(input);
      const v = opts.reads[text.slice("bills-fixture:".length)];
      if (v === undefined) throw new Error(`no read fixture for ${text}`);
      return v;
    },
  };
  const ports: Ports = { ...real, reader };
  const app = (await buildApp({ env, ports })).app;
  return {
    app, db, ports,
    readerCalls: () => calls,
    async call(who, method, url, body) {
      const res = await app.inject({ method: method as "GET", url, headers: { authorization: `Bearer ${who === "nobody" ? "none" : tokens[who]}` }, ...(body === undefined ? {} : { payload: body as object }) });
      return { status: res.statusCode, text: res.body, body: JSON.parse(res.body || "null") as unknown };
    },
    rows: async (text, v = []) => (await db.pool.query(text, v)).rows as Array<Record<string, unknown>>,
    async close() {
      await app.close();
      await db.close();
      pg.stop();
      rmSync(filesDir, { recursive: true, force: true });
    },
  };
}

/** A value inside a JSON answer by its dotted path. */
export const g = (v: unknown, path: string): unknown => path.split(".").reduce<unknown>((cur, k) => (cur !== null && typeof cur === "object" ? (cur as Record<string, unknown>)[k] : undefined), v);

/**
 * A describe that needs a throwaway Postgres. It skips only when the binaries are missing AND no database is set for
 * the run; with TRAMP_DATABASE_URL set it always runs (a missing initdb then fails the run instead of hiding it), and a
 * skip names its reason.
 */
export function dbDescribe(name: string, body: () => void): void {
  if (postgresAvailable() || process.env.TRAMP_DATABASE_URL !== undefined) describe(name, body);
  else describe.skip(`${name} [skipped: initdb, pg_ctl, psql or openssl is not on PATH and TRAMP_DATABASE_URL is not set]`, body);
}
