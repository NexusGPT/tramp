/**
 * The test bench of lane svc-intake: the REAL service (buildApp, the real route files, the real core) over a
 * throwaway Postgres (one per run, named by INTAKE_PG), migrated with 0001 to 0004 (the real intake tables and the
 * organisation's three switches), then loaded with the demo
 * seed (today 2026-11-17: Groupe Aurore, Camille member of Aurore, Marc finance lead). Ports are buildPorts(env)'s own
 * (sink sender, disk files in a temporary folder) except the reader, which answers test files (bytes starting
 * `intake-fixture:`) with stated values. The intake mail source is a sink that holds only what a test delivers.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReadValues } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { createIntakeMailSink, setIntakeMailSource } from "../../../src/areas/intake/mail-source.js";
import { readIntakeMail } from "../../../src/areas/intake/usecases/read-intake-mail.js";
import { buildApp } from "../../../src/app.js";
import { openDatabase, openSessionFor } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import type { Ports } from "../../../src/ports/index.js";
import { buildPorts } from "../../../src/ports/build.js";
import { makeClock } from "../../../src/ports/clock.js";
import { readEnv } from "../../../src/ports/env.js";
import { startLocalPostgres } from "../../fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "../../fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../../../", import.meta.url));
export const PEOPLE = ["camille", "marc", "sofia", "yann", "accountant"] as const;
export type Who = (typeof PEOPLE)[number];

export const eur = (cents: number) => ({ cents, currency: "EUR" as const });
export const values = (v: Partial<ReadValues>): ReadValues => ({
  supplier: null, invoiceNumber: null, total: null, vat: null, date: null, dueOn: null, reference: null, iban: null,
  confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0.99 }, ...v,
});
/** A test file: its bytes name the fixture the reader answers. */
export const fixtureBytes = (key: string) => new Uint8Array(Buffer.from(`intake-fixture:${key}`));
export const fileOf = (key: string, contentType = "application/pdf") => ({ fileName: `${key}.pdf`, contentType, contentBase64: Buffer.from(`intake-fixture:${key}`).toString("base64") });

export interface Bench {
  app: FastifyInstance;
  db: CoreDatabase;
  ports: Ports;
  sink: ReturnType<typeof createIntakeMailSink>;
  call(who: Who | "nobody", method: string, url: string, body?: unknown): Promise<{ status: number; body: unknown; text: string }>;
  rows(text: string, v?: unknown[]): Promise<Array<Record<string, unknown>>>;
  runJob(now?: string): Promise<Record<string, number | string>>;
  /** Closes the service and builds a new one on the same database: a restart of the copy. */
  restart(): Promise<void>;
  close(): Promise<void>;
}

export async function startBench(name: string, opts: { reads: Record<string, ReadValues> }): Promise<Bench> {
  const pg: Pick<LocalPostgres, "url" | "psqlFile" | "createDatabase" | "stop"> = process.env.INTAKE_PG ? sharedPostgres(process.env.INTAKE_PG) : await startLocalPostgres();
  pg.createDatabase(name);
  for (const f of ["0001_stores.sql", "0002_service_records.sql", "0003_v2_records.sql", "0004_v1_extensions.sql"]) pg.psqlFile(name, join(SERVER, "migrations", f));
  const filesDir = mkdtempSync(join(tmpdir(), "tramp-intake-files-"));
  const settings = { TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url(name), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: filesDir };
  const seeded = spawnSync("npx", ["tsx", "seed/index.ts"], { cwd: SERVER, env: { ...process.env, ...settings }, encoding: "utf8", timeout: 180_000 });
  if (seeded.status !== 0) throw new Error(`seed failed (${seeded.status}): ${seeded.stdout}${seeded.stderr}`);
  const env = readEnv(settings);
  const db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
  // bills-intake reads a mailed file only while the organisation's AI key works (read-file.ts aiKeyWorks): the bench says
  // it does, so the fake reader reads EXT-22's file; no key is stored or used
  await db.pool.query(`INSERT INTO ai_setting (id, organisation_id, route, key_state) VALUES ('aset_intakebench', 'org_demogroup', 'own_key', 'works') ON CONFLICT (id) DO NOTHING`);
  const tokens: Partial<Record<Who, string>> = {};
  for (const who of PEOPLE) {
    const email = who === "accountant" ? "accountant@fiduciaire-example.test" : `${who}@centres-example.test`;
    const s = await openSessionFor(db, makeClock(env), { email, name: who });
    if (s === null) throw new Error(`no session for ${who}`);
    tokens[who] = s.token;
  }
  const real = buildPorts(env);
  const reader = {
    describe: () => real.reader.describe(),
    read: async (input: Parameters<typeof real.reader.read>[0]) => {
      const text = Buffer.from(input.bytes).toString("utf8");
      if (!text.startsWith("intake-fixture:")) return real.reader.read(input);
      const v = opts.reads[text.slice("intake-fixture:".length)];
      if (v === undefined) throw new Error(`no read fixture for ${text}`);
      return v;
    },
  };
  const ports: Ports = { ...real, reader };
  let app = (await buildApp({ env, ports })).app;
  const sink = createIntakeMailSink();
  const restore = setIntakeMailSource(sink);
  const log = (level: string, event: string, fields: Record<string, unknown>) => (level === "error" ? console.error(event, fields) : undefined);
  return {
    get app() {
      return app;
    },
    db, ports, sink,
    async call(who, method, url, body) {
      const res = await app.inject({ method: method as "GET", url, headers: { authorization: `Bearer ${who === "nobody" ? "none" : tokens[who]}` }, ...(body === undefined ? {} : { payload: body as object }) });
      return { status: res.statusCode, text: res.body, body: JSON.parse(res.body || "null") as unknown };
    },
    rows: async (text, v = []) => (await db.pool.query(text, v)).rows as Array<Record<string, unknown>>,
    async restart() {
      await app.close();
      app = (await buildApp({ env, ports })).app;
    },
    runJob: (now = "2026-11-17T09:00:00+01:00") => readIntakeMail({ db, ports, log }, { today: now.slice(0, 10), now }),
    async close() {
      restore();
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
 * One Postgres for the whole run (the lead's rule for a machine short of memory): INTAKE_PG names a server the runner
 * started itself (`postgres://tramp@127.0.0.1:<port>`, its socket under /tmp) and stops by its pid; each spec file only
 * creates its own database on it and drops it at the end.
 */
function sharedPostgres(base: string): Pick<LocalPostgres, "url" | "psqlFile" | "createDatabase" | "stop"> {
  const u = new URL(base);
  const psql = (db: string, args: string[]) => execFileSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-h", u.hostname, "-p", u.port, "-U", u.username, "-d", db, ...args], { stdio: "pipe" });
  let made = "";
  return {
    url: (db) => `${base}/${db}`,
    psqlFile: (db, file) => void psql(db, ["-f", file]),
    createDatabase: (db) => {
      made = db;
      psql("postgres", ["-c", `DROP DATABASE IF EXISTS ${db}`, "-c", `CREATE DATABASE ${db}`]);
    },
    stop: () => void (made === "" ? undefined : psql("postgres", ["-c", `DROP DATABASE IF EXISTS ${made} WITH (FORCE)`])),
  };
}
