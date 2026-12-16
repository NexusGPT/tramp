/**
 * The rig of the high-risk tests: the REAL service (server/src/app.ts buildApp, the real route files, the real
 * server-core) on its own scratch database, driven through its HTTP routes by people who sign in with the
 * email code, exactly as the phone does.
 *
 * What the rig replaces, and why each is the production call path:
 * - reader: a deterministic reader port. The use cases call ports.reader.read() with the uploaded bytes; the
 *   rig answers the read values a real reader would give for that fixture (a photo reading €1,731.39). The
 *   check, the pair and the approval logic stay the service's own.
 * - bank: the real bank adapter, wrapped to COUNT createPayment calls (and optionally slow them down).
 * - clock: the service clock, fixed to 2026-11-17 like the demo seed; one test moves it day by day.
 * Every other port (mail, sender, push, files, pdf) is the real adapter of buildPorts.
 *
 * Database: when TRAMP_DATABASE_URL is set, each test file gets its OWN scratch database on that server
 * (CREATE DATABASE), then `npm run migrate` and `npm run seed` run on it, as the contract's scripts say. The
 * scratch database is dropped at the end. Without TRAMP_DATABASE_URL the rig still starts (the wave-0 stub
 * service needs none) and every database read fails loudly.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReadValues } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { expect } from "vitest";
import { buildApp } from "../../src/app.js";
import { buildPorts } from "../../src/ports/build.js";
import { makeClock } from "../../src/ports/clock.js";
import type { BankPort, Clock, Ports, ReaderPort, ServerEnv } from "../../src/ports/index.js";
import { readEnv } from "../../src/ports/env.js";

export const SERVER_DIR = fileURLToPath(new URL("../../", import.meta.url));
export const DEMO_TODAY = "2026-11-17";
/** Scratch database + `npm run migrate` + `npm run seed` can take a while on a loaded machine. */
export const RIG_TIMEOUT_MS = 240_000;
/** One high-risk journey through the service. */
export const TEST_TIMEOUT_MS = 180_000;

/** People of the demo group, as contracts/examples/getMe.*.json name them (the seed must keep these emails). */
export const CAMILLE = "camille@centres-example.test";
export const MARC = "marc@centres-example.test";

export interface Answer {
  status: number;
  body: unknown;
  /** The raw body text, for byte-for-byte comparisons. */
  text: string;
}

export interface SignedIn {
  token: string;
  personId: string;
  me: MeLike;
}

export interface MeLike {
  person: { id: string; name: string; email: string };
  access: { role: string };
  organisation: { id: string; name: string };
  entitiesInScope: Array<{ id: string; name: string }>;
  loneMode: boolean;
  groupShown: boolean;
}

export interface BankCall {
  idempotencyKey: string;
  toIban: string;
  amount: { cents: number; currency: string };
  /** BILL-53 / BILL-61, as the caller asked them (absent when not given). */
  requestedDate?: string;
  instant?: boolean;
}

export interface Rig {
  app: FastifyInstance;
  env: ServerEnv;
  ports: Ports;
  bankCalls: BankCall[];
  /** What the rig did before the first test: scratch database, migrate, seed (printed in the run log). */
  setupLog: string[];
  dbUrl: string | null;
  call(method: string, url: string, opts?: { token?: string; body?: unknown }): Promise<Answer>;
  signIn(email: string): Promise<SignedIn>;
  signUp(input: { email: string; personName: string; organisationName: string; firstEntityName: string }): Promise<SignedIn>;
  invite(lead: SignedIn, input: { name: string; email: string; access: unknown }): Promise<SignedIn>;
  /** Rows of a query on the scratch database, each row a list of text cells. Fails when there is no database. */
  sql(query: string): string[][];
  close(): Promise<void>;
}

/** A file whose bytes name a fixture of the rig's reader. */
export function fixtureFile(key: string, contentType: "image/jpeg" | "application/pdf" = "image/jpeg") {
  return {
    fileName: contentType === "image/jpeg" ? `${key}.jpg` : `${key}.pdf`,
    contentType,
    contentBase64: Buffer.from(`tramp-high-risk-fixture:${key}`, "utf8").toString("base64"),
  };
}

export function money(cents: number) {
  return { cents, currency: "EUR" as const };
}

/** Read values with full confidence; every field the reader of a real invoice fills. */
export function readValues(v: Partial<ReadValues> & { total: ReadValues["total"] }): ReadValues {
  return {
    supplier: null,
    invoiceNumber: null,
    vat: null,
    date: null,
    dueOn: null,
    reference: null,
    iban: null,
    ...v,
    confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0.99 }, // the contract's 4 keys (ReadValues.confidence is strict)
  } as ReadValues;
}

function fixtureReader(fixtures: Record<string, ReadValues>): ReaderPort {
  return {
    describe: () => ({ state: "fake", note: "high-risk rig reader: fixture read values" }),
    read: async ({ bytes }) => {
      const text = Buffer.from(bytes).toString("utf8");
      const key = text.startsWith("tramp-high-risk-fixture:") ? text.slice("tramp-high-risk-fixture:".length) : null;
      const values = key === null ? undefined : fixtures[key];
      if (!values) throw new Error(`high-risk rig reader: no fixture for bytes ${JSON.stringify(text.slice(0, 60))}`);
      return values;
    },
  };
}

function countingBank(inner: BankPort, calls: BankCall[], delayMs: number): BankPort {
  return {
    describe: () => inner.describe(),
    listMovements: (input) => inner.listMovements(input),
    balance: (input) => inner.balance(input),
    createPayment: async (input) => {
      calls.push({
        idempotencyKey: input.idempotencyKey,
        toIban: input.toIban,
        amount: input.amount,
        ...(input.requestedDate === undefined ? {} : { requestedDate: input.requestedDate }),
        ...(input.instant === undefined ? {} : { instant: input.instant }),
      });
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      return inner.createPayment(input);
    },
  };
}

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv): { code: number | null; out: string } {
  const r = spawnSync(cmd, args, { cwd: SERVER_DIR, env, encoding: "utf8", timeout: 180_000 });
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? String(r.error) : ""}`.trim() };
}

/** On success the rows are stdout with only its final line ends removed: a row whose last column is empty keeps it
 * (trimming the whole output dropped that column's tab). On failure, stdout and stderr together, trimmed. */
function psql(url: string, query: string): { code: number | null; out: string } {
  const r = spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-At", "-F", "\t", "-c", query], { cwd: SERVER_DIR, env: process.env, encoding: "utf8", timeout: 180_000 });
  if (r.status === 0) return { code: 0, out: (r.stdout ?? "").replace(/\n+$/, "") };
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? String(r.error) : ""}`.trim() };
}

function withDatabase(url: string, name: string): string {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
}

export interface RigOptions {
  /** A name for the scratch database (lowercase letters, digits). */
  name: string;
  /** Load the demo seed of 17 Nov 2026 (`npm run seed`). */
  seed: boolean;
  fixtures?: Record<string, ReadValues>;
  /** Slow each bank createPayment down, to widen the window of two simultaneous taps. */
  bankDelayMs?: number;
  clock?: Clock;
  envExtra?: Record<string, string>;
}

export async function startRig(opts: RigOptions): Promise<Rig> {
  const setupLog: string[] = [];
  const base = process.env.TRAMP_DATABASE_URL;
  let dbUrl: string | null = null;
  if (!base) {
    setupLog.push("database: TRAMP_DATABASE_URL is not set, so the rig has no database (the stub service needs none)");
  } else {
    const dbName = `tramp_hr_${opts.name}_${process.pid}_${Date.now().toString(36)}`.toLowerCase().replace(/[^a-z0-9_]/g, "");
    const created = psql(base, `CREATE DATABASE ${dbName}`);
    setupLog.push(`database: CREATE DATABASE ${dbName} -> exit ${created.code} ${created.out}`);
    if (created.code === 0) dbUrl = withDatabase(base, dbName);
  }

  const env = readEnv({
    TZ: "Europe/Brussels",
    TRAMP_TODAY: DEMO_TODAY,
    TRAMP_MAIL_LIVE: "no",
    TRAMP_SENDER_LIVE: "no",
    // A fresh sealing key per rig, as a real deployment has one; never a fixed value in the repo.
    TRAMP_SECRET_KEY: randomBytes(32).toString("base64"),
    TRAMP_FILES_DIR: join(tmpdir(), `tramp-hr-files-${opts.name}-${process.pid}`),
    ...(dbUrl ? { TRAMP_DATABASE_URL: dbUrl } : {}),
    ...opts.envExtra,
  });

  if (dbUrl) {
    const scriptEnv = { ...process.env, TRAMP_DATABASE_URL: dbUrl, TRAMP_TODAY: DEMO_TODAY, TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no", TRAMP_FILES_DIR: env.TRAMP_FILES_DIR }; // the seed writes its files in the rig's own folder, never the copy's data/files
    const migrated = run("npm", ["run", "-s", "migrate"], scriptEnv);
    setupLog.push(`npm run migrate -> exit ${migrated.code}: ${migrated.out.slice(0, 400)}`);
    if (opts.seed) {
      const seeded = run("npm", ["run", "-s", "seed"], scriptEnv);
      setupLog.push(`npm run seed -> exit ${seeded.code}: ${seeded.out.slice(0, 400)}`);
    }
  }

  const bankCalls: BankCall[] = [];
  const real = buildPorts(env);
  const ports: Ports = {
    ...real,
    reader: fixtureReader(opts.fixtures ?? {}),
    bank: countingBank(real.bank, bankCalls, opts.bankDelayMs ?? 0),
    clock: opts.clock ?? makeClock(env),
  };
  const { app } = await buildApp({ env, ports });
  console.log(`[high-risk rig ${opts.name}]\n  ${setupLog.join("\n  ")}`);

  const call: Rig["call"] = async (method, url, o = {}) => {
    const res = await app.inject({
      method: method as "GET",
      url,
      headers: o.token ? { authorization: `Bearer ${o.token}` } : {},
      ...(o.body !== undefined ? { payload: o.body as object } : {}),
    });
    let body: unknown = null;
    try {
      body = res.body ? JSON.parse(res.body) : null;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body, text: res.body };
  };

  const latestCode = async (email: string): Promise<string> => {
    const sent = await ports.sender.sent();
    const mine = sent.filter((s) => s.to.toLowerCase() === email.toLowerCase());
    const last = mine[mine.length - 1];
    expect(last, `the sign-in code for ${email} must be in the sender's sink`).toBeDefined();
    return last!.code;
  };

  const asSignedIn = (a: Answer, what: string): SignedIn => {
    expectStatus(a, what === "createOrganisation" ? 201 : 200, what);
    const b = a.body as { token: string; me: MeLike };
    return { token: b.token, personId: b.me.person.id, me: b.me };
  };

  const signIn: Rig["signIn"] = async (email) => {
    expectStatus(await call("POST", "/v1/auth/code", { body: { email, purpose: "sign_in" } }), 202, `requestCode for ${email}`);
    const code = await latestCode(email);
    return asSignedIn(await call("POST", "/v1/auth/session", { body: { email, code } }), "openSession");
  };

  const signUp: Rig["signUp"] = async (i) => {
    expectStatus(await call("POST", "/v1/auth/code", { body: { email: i.email, purpose: "sign_up" } }), 202, `requestCode sign_up for ${i.email}`);
    const code = await latestCode(i.email);
    const a = await call("POST", "/v1/organisation", {
      body: {
        email: i.email,
        code,
        personName: i.personName,
        organisationName: i.organisationName,
        hasSubsidiaries: false,
        entityWord: { singular: "Company", plural: "Companies" },
        firstEntityName: i.firstEntityName,
      },
    });
    return asSignedIn(a, "createOrganisation");
  };

  const invite: Rig["invite"] = async (lead, i) => {
    expectStatus(await call("POST", "/v1/people", { token: lead.token, body: { ...i, jobTitle: null } }), 201, `invitePerson ${i.email}`);
    return signIn(i.email);
  };

  const sql: Rig["sql"] = (query) => {
    if (!dbUrl) throw new Error(`no scratch database (TRAMP_DATABASE_URL unset or CREATE DATABASE failed): cannot run ${query}`);
    const r = psql(dbUrl, query);
    if (r.code !== 0) throw new Error(`psql failed (exit ${r.code}) on ${query}: ${r.out}`);
    return r.out === "" ? [] : r.out.split("\n").map((line) => line.split("\t"));
  };

  const close: Rig["close"] = async () => {
    await app.close();
    if (dbUrl && base) {
      const name = new URL(dbUrl).pathname.slice(1);
      psql(base, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    }
  };

  return { app, env, ports, bankCalls, setupLog, dbUrl, call, signIn, signUp, invite, sql, close };
}

/** Fails with the service's own answer in the message, so a red log says what the service did. */
export function expectStatus(a: Answer, status: number, what: string): void {
  expect(a.status, `${what}: expected ${status}, the service answered ${a.status} ${a.text.slice(0, 300)}`).toBe(status);
}

/** A refusal: any 4xx answer whose body is the contract's ApiError with the given code. */
export function expectRefused(a: Answer, codes: string[], what: string): void {
  const code = (a.body as { error?: { code?: string } } | null)?.error?.code;
  expect(
    a.status >= 400 && a.status < 500 && code !== undefined && codes.includes(code),
    `${what}: expected a refusal (${codes.join(" or ")}), the service answered ${a.status} ${a.text.slice(0, 300)}`,
  ).toBe(true);
}

/** One count from a `SELECT count(*) …`. */
export function count(rig: Rig, query: string): number {
  const rows = rig.sql(query);
  return Number(rows[0]?.[0] ?? Number.NaN);
}

/** SQL text literal. Ids are checked against the id pattern before they reach a query. */
export function lit(id: string): string {
  if (!/^[a-z]{2,4}_[0-9a-z]{6,40}$/.test(id)) throw new Error(`not an id: ${id}`);
  return `'${id}'`;
}

/** A run-unique email on the invented domains (no real mailbox). */
export function freshEmail(who: string): string {
  return `${who}-${process.pid}-${Date.now().toString(36)}@tramp-hr.example`;
}
