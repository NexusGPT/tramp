/**
 * The kit of the books money tests of version 2 (lane tests-money-books, wave 1): one spec file per high-risk row
 * of section 9 of docs/spec/accounting-coding.md (ACC), accounting-sync.md (SYNC), month-end-close.md (CLOSE),
 * receivables.md (INV) and multi-entity.md (ENT). Each spec names the row it protects in its first comment line.
 *
 * How a spec runs, and why each piece is the production call path:
 * - The REAL service: the version 1 high-risk rig (../../rig.ts startRig: buildApp, the real route files, the core,
 *   a scratch database with `npm run migrate` and the version 1 demo seed of 17 Nov 2026), driven through HTTP.
 * - Every version 2 request is called by its operationId through the FROZEN route table of the contract
 *   (V2.V2_ROUTES: method + path), never through a path typed in the spec.
 * - `expectBuilt` runs first in every check: each version 2 request the check drives must be served. Until the
 *   area's route file lands, the core answers 501 not_built for it (server/src/core/hooks.ts addV2Stubs), so every
 *   spec is RED on the stub service for that reason, and the message names the requests and their route file.
 * - Data: the version 1 demo seed (people, centres, movements, bills, suppliers); version 2 records of the contract
 *   (V2.V2_RECORDS, 76 schemas) seeded by `seedV2`, which checks the row against the contract BEFORE it writes;
 *   stores the area file defines without a contract schema go through the area's own requests, else `seedStore`
 *   (named in the lane handoff as an assumption on table and column names).
 * - Records a spec seeds carry the lane in their id body (docs/DIGEST-V2.md): `cod_testsmoneybo0001`.
 * - Outside systems (the accounting software, the AI provider, the payment provider, the ECB) are observed through
 *   the sink of their port, as version 1 does for mail (`ports.mail.sent()`): `portLog` reads it and fails with
 *   the handback when the port exposes none.
 */
import { V2 } from "@tramp/contracts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { loadAreaJobs } from "../../../../src/jobs/index.js";
import { openDatabase } from "../../../../src/core/database.js";
import type { JobContext } from "../../../../src/jobs/context.js";
import { CAMILLE, MARC, RIG_TIMEOUT_MS, SERVER_DIR, TEST_TIMEOUT_MS, expectRefused, expectStatus, lit, startRig } from "../../rig.js";
import type { Answer, Rig, RigOptions, SignedIn } from "../../rig.js";

export { CAMILLE, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, expectRefused, expectStatus, lit };
export type { Answer, Rig, SignedIn };

// ------------------------------------------------------------------ the demo group of the version 1 seed
/** Ids of server/seed/data/group.ts and aurore-open.ts (the seed keeps them: the version 1 journeys read them). */
export const ORG = "org_demogroup";
export const AURORE = "ent_aurore01";
export const LUMEN = "ent_lumen001";
export const COBALT = "ent_cobalt01";
export const PER = { camille: "per_camille1", marc: "per_marc0001", sofia: "per_sofia001", yann: "per_yann0001", accountant: "per_account1" } as const;
export const EMAIL = {
  camille: CAMILLE,
  marc: MARC,
  sofia: "sofia@centres-example.test",
  yann: "yann@centres-example.test",
  accountant: "accountant@fiduciaire-example.test",
} as const;
/** Garage Nordique, Aurore, 17 Oct 2026, €1,731.40 (the journey 1 payment). */
export const MV_GARAGE = "mv_gn20261017";
/** Lumiere Print BV, Aurore, €1,881.01 on 10 Nov and again on 12 Nov (the paid-twice pair). */
export const MV_LUMIERE_1 = "mv_lp20261110";
export const MV_LUMIERE_2 = "mv_lp20261112";
export const DEMO_TODAY = "2026-11-17";

// ------------------------------------------------------------------ ids
const LANE_BODY = "testsmoneybo";
/** A record id this lane seeds: `<prefix>_testsmoneybo<4 digits>` (docs/DIGEST-V2.md "Test id ranges per lane"). */
export function laneId(prefix: string, n: number): string {
  return `${prefix}_${LANE_BODY}${String(n).padStart(4, "0")}`;
}
/** An id of the right shape that names no record: the control of every "same as missing" check. */
export function missingId(prefix: string): string {
  return `${prefix}_${LANE_BODY}9999`;
}

// ------------------------------------------------------------------ the rig
export async function booksRig(name: string, opts: Omit<RigOptions, "name" | "seed"> = {}): Promise<Rig> {
  return startRig({ name: `books${name}`, seed: true, ...opts });
}

// ------------------------------------------------------------------ requests of the frozen route table
export function routeOf(operationId: string): V2.V2RouteSpec {
  const route = V2.V2_ROUTES.find((r) => r.operationId === operationId);
  if (!route) throw new Error(`no version 2 request named ${operationId} in contracts/src/v2/route-table.ts`);
  return route;
}

function fillPath(path: string, params: Record<string, string>): string {
  return path.replace(/\{([A-Za-z0-9_]+)\}/g, (_m, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`path parameter {${name}} of ${path} is not given`);
    return encodeURIComponent(value);
  });
}

function queryString(query: Record<string, string | number | boolean | null | undefined> | undefined): string {
  if (!query) return "";
  const parts = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

export interface OpCall {
  who?: SignedIn | null;
  params?: Record<string, string>;
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  /** Extra headers (a signature header of an inbound hook). */
  headers?: Record<string, string>;
}

/** Calls a version 2 request by its operationId: method and path come from the contract's route table. */
export async function callOp(rig: Rig, operationId: string, c: OpCall = {}): Promise<Answer> {
  const route = routeOf(operationId);
  const url = fillPath(route.path, c.params ?? {}) + queryString(c.query);
  if (!c.headers) return rig.call(route.method, url, { token: c.who?.token, body: c.body });
  const res = await rig.app.inject({
    method: route.method as "GET",
    url,
    headers: { ...(c.who ? { authorization: `Bearer ${c.who.token}` } : {}), ...c.headers },
    ...(c.body !== undefined ? { payload: c.body as object } : {}),
  });
  let body: unknown = null;
  try {
    body = res.body ? JSON.parse(res.body) : null;
  } catch {
    body = res.body;
  }
  return { status: res.statusCode, body, text: res.body };
}

/**
 * GATE (as the payables set does): a spec is SKIPPED while any version 2 route file it drives
 * (server/src/routes/v2-*.ts) is missing, and its skip line names those files, so a whole-list run on master is not red
 * for parts nobody has built yet. TRAMP_HR_V2=red runs every spec anyway: that is the red-first proof on the stubs.
 * The day the last route file of a spec lands, the spec runs by default and its area part must turn it green.
 * `operationIds` is the same list the spec's `expectBuilt` reads. The rig starts in the gated beforeAll, so a skipped
 * spec costs nothing.
 */
export function booksGate(operationIds: readonly string[]): {
  run: boolean;
  missing: string[];
  beforeAll: (fn: () => Promise<void>, timeout?: number) => void;
  afterAll: (fn: () => Promise<void>, timeout?: number) => void;
  it: (title: string, opts: { timeout?: number }, fn: () => Promise<void>) => void;
} {
  const files = [...new Set(operationIds.map((op) => routeOf(op).file))].sort();
  const missing = files.filter((f) => !existsSync(join(SERVER_DIR, "src", "routes", `${f}.ts`))).map((f) => `server/src/routes/${f}.ts`);
  const run = missing.length === 0 || process.env.TRAMP_HR_V2 === "red";
  return {
    run,
    missing,
    beforeAll: (fn, timeout) => {
      if (run) beforeAll(fn, timeout);
    },
    afterAll: (fn, timeout) => {
      if (run) afterAll(fn, timeout);
    },
    it: (title, opts, fn) => {
      if (run) it(title, opts, fn);
      else it.skip(`${title}: waits for ${missing.join(", ")} (TRAMP_HR_V2=red runs it now)`, () => {});
    },
  };
}

/**
 * Every version 2 request a check drives must be served. On the stub service each answers 501 not_built before any
 * session check (server/src/core/hooks.ts), so this is the first red of every spec until its area lands.
 */
export async function expectBuilt(rig: Rig, operationIds: readonly string[]): Promise<void> {
  const notBuilt: string[] = [];
  for (const op of operationIds) {
    const route = routeOf(op);
    const dummy: Record<string, string> = {};
    for (const m of route.path.matchAll(/\{([A-Za-z0-9_]+)\}/g)) dummy[m[1]!] = m[1] === "month" ? "2026-10" : missingId("zz");
    const a = await rig.call(route.method, fillPath(route.path, dummy), route.method === "GET" || route.method === "DELETE" ? {} : { body: {} });
    if (a.status === 501 && errorCode(a) === "not_built") notBuilt.push(`${op} (${route.method} ${route.path}, server/src/routes/${route.file}.ts)`);
  }
  expect(notBuilt, `these requests are not built yet (501 not_built); the check cannot run before they are served`).toEqual([]);
}

export function errorCode(a: Answer): string | undefined {
  return (a.body as { error?: { code?: string } } | null)?.error?.code;
}

/** 404 not_found with the body of a missing record, once each id is masked (docs/CONTRACT.md "## Errors"). */
export async function expectSameAsMissing(rig: Rig, label: string, real: () => Promise<Answer>, missing: () => Promise<Answer>, realId: string, missingIdValue: string): Promise<void> {
  const r = await real();
  const m = await missing();
  expect.soft(r.status, `${label}: answered ${r.status} ${r.text.slice(0, 200)}; must be 404 not_found`).toBe(404);
  expect.soft(errorCode(r), `${label}: error code`).toBe("not_found");
  expect.soft(m.status, `${label}: control, a record that does not exist answers 404`).toBe(404);
  const mask = (a: Answer, id: string) => a.text.split(id).join("<id>");
  expect.soft(mask(r, realId), `${label}: the body must equal the body of a missing record`).toBe(mask(m, missingIdValue));
}

/** The `items` (or `rows`) list of a list answer; fails when the answer carries neither. */
export function itemsOf<T = Record<string, unknown>>(a: Answer, what: string): T[] {
  const b = a.body as { items?: T[]; rows?: T[] } | T[] | null;
  if (Array.isArray(b)) return b;
  const list = b?.items ?? b?.rows;
  expect(Array.isArray(list), `${what}: the answer must hold a list (items or rows), got ${a.text.slice(0, 200)}`).toBe(true);
  return list as T[];
}

// ------------------------------------------------------------------ database reads and seeds
export interface Column {
  name: string;
  dataType: string;
  udt: string;
}

function columnsOf(rig: Rig, table: string): Map<string, Column> {
  if (!/^[a-z][a-z0-9_]*$/.test(table)) throw new Error(`not a table name: ${table}`);
  const rows = rig.sql(`SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${table}'`);
  if (rows.length === 0) throw new Error(`table ${table} does not exist on this database: the version 2 tables (lane db-v2, migration 0003_v2) are not applied`);
  return new Map(rows.map(([name, dataType, udt]) => [name!, { name: name!, dataType: dataType!, udt: udt! }]));
}

const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const sqlText = (s: string) => `'${s.replace(/'/g, "''")}'`;
const isMoney = (v: unknown): v is { cents: number; currency: string; sign?: string } =>
  typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as { cents?: unknown }).cents === "number" && typeof (v as { currency?: unknown }).currency === "string";

const isRate = (v: unknown): v is { micros: number; currency: string; per: string } =>
  typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as { micros?: unknown }).micros === "number" && typeof (v as { per?: unknown }).per === "string";

/** Columns and SQL values of one row, after the table's own shape: Money as x_cents + x_currency, a Rate as x_micros + x_currency + x_per (docs/CONTRACT.md), or jsonb. */
export function encodeRow(table: string, row: Record<string, unknown>, cols: Map<string, Column>): { names: string[]; values: string[] } {
  const names: string[] = [];
  const values: string[] = [];
  const put = (name: string, value: string) => {
    names.push(`"${name}"`);
    values.push(value);
  };
  for (const [key, value] of Object.entries(row)) {
    if (value === undefined) continue;
    const c = snake(key);
    if (isMoney(value) && cols.has(`${c}_cents`)) {
      put(`${c}_cents`, String(value.cents));
      if (cols.has(`${c}_currency`)) put(`${c}_currency`, sqlText(value.currency));
      if (value.sign !== undefined && cols.has(`${c}_sign`)) put(`${c}_sign`, sqlText(value.sign));
      continue;
    }
    if (isRate(value) && cols.has(`${c}_micros`)) {
      put(`${c}_micros`, String(value.micros));
      if (cols.has(`${c}_currency`)) put(`${c}_currency`, sqlText(value.currency));
      if (cols.has(`${c}_per`)) put(`${c}_per`, sqlText(value.per));
      continue;
    }
    const col = cols.get(c);
    if (!col) {
      if (value === null && cols.has(`${c}_cents`)) {
        put(`${c}_cents`, "NULL");
        if (cols.has(`${c}_currency`)) put(`${c}_currency`, "NULL");
        continue;
      }
      throw new Error(`seed ${table}: the table has no column ${c} (nor ${c}_cents) for the field ${key}`);
    }
    if (value === null) put(c, "NULL");
    else if (col.udt === "jsonb" || col.udt === "json") put(c, `${sqlText(JSON.stringify(value))}::jsonb`);
    else if (Array.isArray(value)) put(c, value.length === 0 ? `'{}'::${col.udt.slice(1)}[]` : `ARRAY[${value.map((v) => sqlText(String(v))).join(", ")}]::${col.udt.slice(1)}[]`);
    else if (typeof value === "boolean") put(c, value ? "TRUE" : "FALSE");
    else if (typeof value === "number") put(c, String(value));
    else if (typeof value === "object") put(c, `${sqlText(JSON.stringify(value))}::jsonb`);
    else put(c, sqlText(String(value)));
  }
  return { names, values };
}

/** Seeds one version 2 record: the row is checked against the contract's schema first, then written as one INSERT. */
export function seedV2(rig: Rig, record: keyof typeof V2.V2_RECORDS, row: Record<string, unknown>): void {
  const schema = V2.V2_RECORDS[record] as { safeParse(v: unknown): { success: boolean; error?: { message: string } } };
  const parsed = schema.safeParse(row);
  if (!parsed.success) throw new Error(`seed ${String(record)}: the row does not fit the contract (contracts/src/v2): ${parsed.error?.message}`);
  const table = String(record);
  const { names, values } = encodeRow(table, row, columnsOf(rig, table));
  rig.sql(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${values.join(", ")})`);
}

/**
 * Seeds one row of a store the area file defines in its section 5 WITHOUT a contract schema (docs/CONTRACT-V2.md
 * "Known gaps": 171 stores). Table and columns are the snake_case names of the area file; the lane handoff lists
 * every use so the db-v2 and area lanes see the names these checks assume.
 */
export function seedStore(rig: Rig, table: string, row: Record<string, unknown>): void {
  const { names, values } = encodeRow(table, row, columnsOf(rig, table));
  rig.sql(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${values.join(", ")})`);
}

/** One number from a `SELECT count(*) …`. */
export function countOf(rig: Rig, query: string): number {
  const rows = rig.sql(query);
  return Number(rows[0]?.[0] ?? Number.NaN);
}

/** A Lumen (or other entity) movement of the version 1 seed. */
export function firstMovementOf(rig: Rig, entityId: string): string {
  const id = rig.sql(`SELECT id FROM movement WHERE entity_id = ${lit(entityId)} AND NOT EXISTS (SELECT 1 FROM coding c WHERE c.subject_type = 'movement' AND c.subject_id = movement.id) ORDER BY date DESC, id LIMIT 1`)[0]?.[0]; // seed v2 codes some movements ready: the tests use uncoded ones
  expect(id, `the demo seed must hold a movement of ${entityId}`).toMatch(/^[a-z]{2,4}_[0-9a-z]{6,40}$/);
  return id!;
}

export function eur(cents: number): { cents: number; currency: "EUR" } {
  return { cents, currency: "EUR" };
}

/** `count` movements of one entity from the version 1 seed, oldest first, leaving out the named ones. */
export function movementsOf(rig: Rig, entityId: string, count: number, leaveOut: readonly string[] = []): string[] {
  const not = leaveOut.length === 0 ? "" : ` AND id NOT IN (${leaveOut.map(lit).join(", ")})`;
  const ids = rig.sql(`SELECT id FROM movement WHERE entity_id = ${lit(entityId)}${not} AND NOT EXISTS (SELECT 1 FROM coding c WHERE c.subject_type = 'movement' AND c.subject_id = movement.id) ORDER BY date, id LIMIT ${count}`).map((r) => r[0]!); // never a movement seed v2 already codes
  expect(ids.length, `the demo seed must hold ${count} movements of ${entityId}`).toBe(count);
  return ids;
}

/** The facts of one seeded movement. */
export function movementFacts(rig: Rig, movementId: string): { cents: number; date: string; counterparty: string; entityId: string } {
  const row = rig.sql(`SELECT amount_cents, to_char(date, 'YYYY-MM-DD'), counterparty, entity_id FROM movement WHERE id = ${lit(movementId)}`)[0];
  expect(row, `movement ${movementId} must exist`).toBeDefined();
  return { cents: Number(row![0]), date: row![1]!, counterparty: row![2]!, entityId: row![3]! };
}

/** The people of the demo group, signed in with the email code. */
export async function people(rig: Rig): Promise<{ camille: SignedIn; marc: SignedIn; accountant: SignedIn; sofia: SignedIn }> {
  return {
    camille: await rig.signIn(EMAIL.camille),
    marc: await rig.signIn(EMAIL.marc),
    accountant: await rig.signIn(EMAIL.accountant),
    sofia: await rig.signIn(EMAIL.sofia),
  };
}

/** The fake bank's Aurore account of the version 1 seed. */
export const AURORE_IBAN = "BE12 3456 7890 2204";
export const LUMEN_IBAN = "BE68 7700 0000 5530";
export const COBALT_IBAN = "BE90 7300 0000 7781";

/** One movement row of the version 1 `movement` table (a currency other than EUR needs the version 2 change of that table). */
export function seedMovement(rig: Rig, m: { n: number; entityId: string; iban: string; date: string; cents: number; currency?: string; counterparty: string; direction?: "out" | "in"; reference?: string | null }): string {
  const id = laneId("mv", m.n);
  seedStore(rig, "movement", {
    id, entityId: m.entityId, bankAccountIban: m.iban, date: m.date, time: null, direction: m.direction ?? "out",
    amount: { cents: m.cents, currency: m.currency ?? "EUR" }, counterparty: m.counterparty, counterpartyIban: null, reference: m.reference ?? null, bankId: `TMB-${m.n}`,
  });
  return id;
}

/** Calls one function of a port's fake (the area lane adds it to buildPorts); a missing one is a handback. */
export async function portDo<T = unknown>(rig: Rig, port: string, method: string, ...args: unknown[]): Promise<T> {
  const p = (rig.ports as unknown as Record<string, Record<string, unknown> | undefined>)[port];
  const fn = p?.[method];
  if (typeof fn !== "function") throw new Error(`handback: the '${port}' port exposes no ${method}() in fake mode; this check drives the outside system through it`);
  return (await (fn as (...a: unknown[]) => Promise<T>).apply(p, args)) as T;
}

// ------------------------------------------------------------------ the ledger account field and codings (ACC)
export const AF_LEDGER = laneId("af", 1);
export const OPT = { o6120: laneId("afo", 6120), o6150: laneId("afo", 6150), o6123: laneId("afo", 6123), o6040: laneId("afo", 6040) } as const;

/** The ledger account field of the books (origin accounting_software) with four options. */
export function seedLedgerField(rig: Rig): void {
  seedV2(rig, "accounting_field", {
    id: AF_LEDGER, organisationId: ORG, entityId: null, kind: "ledger_account", origin: "accounting_software", externalRef: "odoo:account", name: "Ledger account",
    displayName: "Ledger account", helperText: null, type: "single_select", state: "active", aiEligible: true, position: 1, guidance: null, defaultOptionId: null,
    splittable: true, appears: null, lockedUntilFieldId: null,
  });
  const options: Array<[string, string, string]> = [
    [OPT.o6120, "6120", "6120 Vehicle maintenance"],
    [OPT.o6150, "6150", "6150 Fuel"],
    [OPT.o6123, "6123", "6123 Telephone"],
    [OPT.o6040, "6040", "6040 Office supplies"],
  ];
  for (const [id, code, name] of options) {
    seedV2(rig, "field_option", { id, organisationId: ORG, fieldId: AF_LEDGER, code, name, description: null, visible: true, externalRef: `odoo:${code}`, entityIds: [] });
  }
}

export interface CodingSeed {
  n: number;
  entityId: string;
  subjectId: string;
  subjectType?: "movement" | "movement_line" | "bill_line" | "pay_back_line" | "invoice_line" | "purchase_line";
  state?: "to_review" | "ready" | "synced";
  option?: string | null;
  valueSource?: "person" | "rule" | "ai" | "default";
  setBy?: string;
  accountingDate?: string;
  ruleId?: string | null;
  confidence?: number | null;
  readyByKind?: "person" | "rule" | "ai";
}

/** One coding with its ledger account value: `cod_testsmoneybo<n>` and `cv_testsmoneybo<n>`. */
/**
 * Seed v2 codes some movements of the demo entities ready (books.ts): a run pushes every ready payment of the entity in
 * (date, id) order. A test that needs ITS payment to be the run's first or only push sends the others back to review.
 */
export function holdOtherReadyCodings(rig: Rig, entityId: string, keep: readonly string[]): void {
  rig.sql(`UPDATE coding SET state = 'to_review', ready_by_kind = NULL, ready_by = NULL, ready_at = NULL WHERE entity_id = ${lit(entityId)} AND state = 'ready' AND subject_id NOT IN (${keep.map(lit).join(", ")})`);
}

export function seedCoding(rig: Rig, s: CodingSeed): { codingId: string; valueId: string } {
  const codingId = laneId("cod", s.n);
  const valueId = laneId("cv", s.n);
  const state = s.state ?? "to_review";
  const source = s.valueSource ?? "person";
  const at = "2026-11-17T09:12:00+01:00";
  seedV2(rig, "coding", {
    id: codingId, organisationId: ORG, entityId: s.entityId, subjectType: s.subjectType ?? "movement", subjectId: s.subjectId, state, source,
    confidence: source === "ai" ? (s.confidence ?? 72) : null, accountingDate: s.accountingDate ?? "2026-10-17",
    readyByKind: state === "to_review" ? null : (s.readyByKind ?? "person"),
    readyBy: state === "to_review" || s.readyByKind === "ai" ? null : s.readyByKind === "rule" ? (s.ruleId ?? null) : PER.marc,
    readyAt: state === "to_review" ? null : at,
    syncedAt: state === "synced" ? at : null, syncedHow: state === "synced" ? "port" : null, syncRef: state === "synced" ? `odoo:move/${s.n}` : null,
    vatPaid: null, vatRecoverable: null, recoverableShare: null, taxCategory: null, version: 1,
  });
  if (s.option !== null) {
    seedV2(rig, "coding_value", {
      id: valueId, organisationId: ORG, codingId, fieldId: AF_LEDGER, optionId: s.option ?? OPT.o6120, text: null, flag: null, date: null, source,
      confidence: source === "ai" ? (s.confidence ?? 72) : null, reason: source === "person" ? null : "seeded by the books money tests", readFrom: null,
      ruleId: s.ruleId ?? null, setBy: source === "person" ? (s.setBy ?? PER.marc) : null, setAt: at, aiOptionId: null, proposalId: null, outsideFilter: false, // a rule or AI value has no person as setter (the contract takes null)
    });
  }
  return { codingId, valueId };
}

/** The stored ledger option of a coding, read from the contract's table (coding_value.option_id). */
export function ledgerOptionOf(rig: Rig, codingId: string): string | null {
  const row = rig.sql(`SELECT option_id FROM coding_value WHERE coding_id = ${lit(codingId)} AND field_id = ${lit(AF_LEDGER)}`)[0];
  return row?.[0] === undefined || row[0] === "" ? null : row[0];
}

export function codingStateOf(rig: Rig, codingId: string): string | undefined {
  return rig.sql(`SELECT state FROM coding WHERE id = ${lit(codingId)}`)[0]?.[0];
}

// ------------------------------------------------------------------ outside systems and jobs
/**
 * The sink of a port the area lanes add to buildPorts in fake mode (the version 1 convention: ports.mail.sent()).
 * The contract names no test sink for the version 2 outside ports; a missing one is a HANDBACK, never a pass.
 */
export async function portLog<T = Record<string, unknown>>(rig: Rig, port: string, method = "recorded"): Promise<T[]> {
  const p = (rig.ports as unknown as Record<string, Record<string, unknown> | undefined>)[port];
  const fn = p?.[method];
  if (typeof fn !== "function") {
    throw new Error(`handback: the '${port}' port exposes no ${method}() sink in fake mode (as ports.mail.sent() does for mail); this check reads the outside system through it`);
  }
  return (await (fn as () => Promise<T[]>).call(p)) ?? [];
}

/** Messages in the mail sink (version 1 port): the count every "no email without a tap" check reads. */
export async function mailSent(rig: Rig): Promise<Array<{ from: string; to: string; subject: string }>> {
  return rig.ports.mail.sent();
}

/**
 * Runs every scheduled job of one area once (server/src/areas/<area>/jobs.ts), as server/src/jobs/index.ts would,
 * at the given time. Each area job is safe to run twice (spine 11). Returns the names of the jobs run; none found
 * fails the check: the area's jobs are part of what the row protects.
 */
export async function runAreaJobs(rig: Rig, area: string, time: { today: string; now: string }): Promise<string[]> {
  const jobs = (await loadAreaJobs()).filter((j) => j.area === area);
  expect(jobs.map((j) => j.name), `the ${area} area must have its scheduled jobs (server/src/areas/${area}/jobs.ts)`).not.toEqual([]);
  const db = openDatabase(rig.env, (m, e) => console.error(m, e.message));
  expect(db, "the jobs need the scratch database").not.toBeNull();
  const ctx: JobContext = { db: db!, ports: rig.ports, log: (level, event, fields) => console[level](JSON.stringify({ event, ...fields })) };
  try {
    for (const job of jobs) await job.run(ctx, time);
  } finally {
    await db!.close?.();
  }
  return jobs.map((j) => j.name);
}

/** The event-log rows of one record (append-only table of docs/CONTRACT.md). */
export function eventsOf(rig: Rig, recordId: string): Array<{ action: string; personId: string }> {
  return rig.sql(`SELECT action, coalesce(person_id, '') FROM event_log WHERE record_id = ${lit(recordId)} ORDER BY at, id`).map(([action, personId]) => ({ action: action!, personId: personId! }));
}

/** Every text value in a JSON answer, flattened: for "must not contain X anywhere" checks. */
export function textOf(value: unknown): string {
  return JSON.stringify(value ?? null);
}

/** One amount of a stored row, whichever way the table keeps Money (x_cents + x_currency, or a jsonb x). */
export function moneyOf(rig: Rig, table: string, id: string, field: string): { cents: number; currency: string } | null {
  const cols = columnsOf(rig, table);
  const c = snake(field);
  if (cols.has(`${c}_cents`)) {
    const row = rig.sql(`SELECT coalesce(${c}_cents::text, ''), coalesce(${cols.has(`${c}_currency`) ? `${c}_currency` : "'EUR'"}, '') FROM ${table} WHERE id = ${lit(id)}`)[0];
    if (!row || row[0] === "") return null;
    return { cents: Number(row[0]), currency: row[1]! };
  }
  if (cols.has(c)) {
    const raw = rig.sql(`SELECT coalesce(${c}::text, '') FROM ${table} WHERE id = ${lit(id)}`)[0]?.[0];
    if (!raw) return null;
    const m = JSON.parse(raw) as { cents: number; currency: string };
    return { cents: Number(m.cents), currency: m.currency };
  }
  throw new Error(`${table} keeps no amount ${field} (no column ${c} nor ${c}_cents)`);
}

// ------------------------------------------------------------------ the accounting software (SYNC, CLOSE)
/**
 * One accounting connection of an entity (store `connection`, kind `accounting`, provider `odoo`: the fields of
 * accounting-sync.md section 5; security-roles.md owns the table's version 2 shape). An assumption on names, listed
 * in the lane handoff.
 */
export function seedOdooConnection(rig: Rig, n: number, entityId: string, remoteCompanyId: string): string {
  const id = laneId("con", n);
  seedStore(rig, "connection", {
    id, entityId, kind: "accounting", provider: "odoo", state: "linked", accessEndsOn: null, lastReadAt: null, label: `Odoo ${remoteCompanyId}`,
    remoteCompanyId, baseUrl: "http://127.0.0.1:9/odoo-fake", isActive: true,
  });
  return id;
}

/** The sync settings of one subject kind of an entity (contract record `sync_setting`). */
export function seedSyncSetting(rig: Rig, n: number, entityId: string, subjectKind: string, nightly: boolean): string {
  const id = laneId("sset", n);
  seedV2(rig, "sync_setting", {
    id, organisationId: ORG, entityId, subjectKind, enabled: true, entryKind: "journal_entry", accounts: null, journalId: null,
    dateUsed: "booking", syncCurrency: "EUR", sendFiles: false, nightly, billsOnApproval: false,
  });
  return id;
}

/** The sync_item rows of one subject, with their state. */
export function syncItemsOf(rig: Rig, subjectId: string): Array<{ id: string; state: string; operation: string; connectionId: string }> {
  return rig
    .sql(`SELECT id, state, operation, connection_id FROM sync_item WHERE subject_id = ${lit(subjectId)} ORDER BY id`)
    .map(([id, state, operation, connectionId]) => ({ id: id!, state: state!, operation: operation!, connectionId: connectionId! }));
}

/** The night after the demo day, Brussels: when the nightly sync runs. */
export const NIGHT_RUN = { today: "2026-11-18", now: "2026-11-18T00:00:00+01:00" } as const;

/** A service clock the check moves (a link's expiry, a schedule's months). `today` is the Brussels date of `now`. */
export function movableClock(startNow: string): { today(): string; now(): string; set(now: string): void } {
  let current = startNow;
  return {
    today: () => current.slice(0, 10),
    now: () => current,
    set: (now: string) => {
      current = now;
    },
  };
}

/**
 * An interface (developer) token of one organisation, made the developer area's way: an app with the
 * client-credentials grant, then POST /v1/oauth/token. Used by the dev_token requests (SYNC interface reports).
 */
export async function devToken(rig: Rig, owner: SignedIn, scopes: readonly string[]): Promise<SignedIn> {
  const app = await callOp(rig, "createDevApp", {
    who: owner,
    body: { name: "Books money tests", reach: "organisation", grantTypes: ["client_credentials"], scopes, redirectUris: [], termsAccepted: true },
  });
  expectStatus(app, 201, "createDevApp");
  const b = app.body as { clientId?: string; clientSecret?: string; id?: string };
  const token = await callOp(rig, "createToken", { body: { grant_type: "client_credentials", client_id: b.clientId ?? b.id, client_secret: b.clientSecret, scope: scopes.join(" ") } });
  expectStatus(token, 201, "createToken");
  const access = (token.body as { access_token?: string }).access_token;
  expect(access, "the token answer carries access_token").toBeTruthy();
  return { token: access!, personId: owner.personId, me: owner.me };
}

/** The demo group's Delvaux Transport supplier (journey 3). */
export function delvauxId(rig: Rig): string {
  const id = rig.sql(`SELECT id FROM supplier WHERE organisation_id = '${ORG}' AND name LIKE 'Delvaux Transport%' ORDER BY id LIMIT 1`)[0]?.[0];
  expect(id, "the demo seed holds Delvaux Transport").toBeTruthy();
  return id!;
}

/** One contract sync_item row (the one sync log). */
export function seedSyncItem(rig: Rig, s: { n: number; organisationId?: string; entityId?: string; subjectType?: string; subjectId: string; connectionId: string; state?: string; cents: number; accountingDate?: string }): string {
  const id = laneId("syi", s.n);
  // A sync item belongs to an entity (sync_item.entity_id NOT NULL): the one given, else its connection's, else its movement's.
  const entityId = s.entityId
    ?? rig.sql(`SELECT entity_id FROM connection WHERE id = ${lit(s.connectionId)} AND entity_id IS NOT NULL`)[0]?.[0]
    ?? rig.sql(`SELECT entity_id FROM movement WHERE id = ${lit(s.subjectId)}`)[0]?.[0];
  if (!entityId) throw new Error(`seedSyncItem ${s.n}: no entity (give entityId, or a connection or movement that has one)`);
  seedV2(rig, "sync_item", {
    id, organisationId: s.organisationId ?? ORG, entityId, subjectType: s.subjectType ?? "bank_movement", subjectId: s.subjectId, writtenByArea: "sync", connectionId: s.connectionId, runId: null,
    operation: "push", state: s.state ?? "queued", idempotencyKey: `tmb-${s.n}`, remoteId: s.state === "synced" ? `account.move,${s.n}` : null, remoteLink: null,
    accountingDate: s.accountingDate ?? "2026-11-17", movedFromDate: null, amount: eur(s.cents), originalAmount: null, errorMessage: null, attempts: null, by: null,
    syncedAt: s.state === "synced" ? "2026-11-17T09:30:00+01:00" : null, readBackAt: null,
  });
  return id;
}

// ------------------------------------------------------------------ invoices to customers (INV)
/** Aurore's invoicing settings (receivables.md 5: invoicing_settings and invoice_series, prefix AUR-2026- from 42). */
export async function arrangeInvoicing(rig: Rig, who: SignedIn, extra: Record<string, unknown> = {}): Promise<void> {
  expectStatus(
    await callOp(rig, "updateInvoicingSettings", {
      who,
      body: { entityId: AURORE, enabled: true, legalName: "Centre Aurore SRL", address: "Rue de l'Exemple 1, 5000 Namur", vatNumber: "BE0000000097", companyNumber: "0000.000.097", iban: AURORE_IBAN, bic: "GEBABEBB", accountHolder: "Centre Aurore", series: { prefix: "AUR-2026-", nextNumber: 42 }, ...extra },
    }),
    200,
    "Aurore's invoicing settings",
  );
}

/** A customer of an entity with its primary contact (receivables.md INV-03). */
export async function arrangeCustomer(rig: Rig, who: SignedIn, name: string, entityId: string = AURORE): Promise<{ customerId: string; contactId: string }> {
  const a = await callOp(rig, "createCustomer", {
    who,
    body: { entityId, name, displayName: name, vatTreatment: "standard", language: "fr", termsDays: 30, contacts: [{ name: "Accounts", email: `accounts@${name.toLowerCase().replace(/[^a-z]/g, "")}.example`, primary: true }] },
  });
  expectStatus(a, 201, `create customer ${name}`);
  const b = a.body as { id: string; contacts?: Array<{ id: string }>; primaryContactId?: string };
  return { customerId: b.id, contactId: b.primaryContactId ?? b.contacts?.[0]?.id ?? "" };
}

/** A draft invoice of one line; `netCents` + 21% VAT (1000.00 net → 1210.00). */
export async function arrangeDraft(rig: Rig, who: SignedIn, c: { customerId: string; contactId: string }, netCents = 100000, dates = { invoiceDate: "2026-11-17", dueDate: "2026-12-17" }): Promise<string> {
  const a = await callOp(rig, "createInvoice", {
    who,
    body: { entityId: AURORE, customerId: c.customerId, contactId: c.contactId, ...dates, currency: "EUR", lines: [{ description: "Services", quantity: 1, unitPrice: eur(netCents), vatRateBasisPoints: 2100 }] },
  });
  expectStatus(a, 201, "create the draft invoice");
  return (a.body as { id: string }).id;
}

/** Review then finalise or send with the review's tap token (INV-13). Returns the answer of the send. */
export async function reviewAndSend(rig: Rig, who: SignedIn, invoiceId: string, mode: "now" | "finalise_only"): Promise<Answer> {
  const review = await callOp(rig, "reviewInvoice", { who, params: { invoiceId } });
  expectStatus(review, 200, "review the invoice");
  const tapToken = (review.body as { tapToken?: string }).tapToken;
  expect(tapToken, `the review gives a tap token: ${review.text.slice(0, 200)}`).toBeTruthy();
  return callOp(rig, "sendInvoice", { who, params: { invoiceId }, body: { tapToken, mode, to: ["accounts@customer.example"], cc: [], subject: "Invoice", body: "Please find the invoice attached." } });
}

/** One stored invoice row: number, state, structured reference, open amount (cents). */
export function invoiceRow(rig: Rig, invoiceId: string): { number: string; state: string; reference: string; open: number | null } {
  const r = rig.sql(`SELECT coalesce(number, ''), state, coalesce(structured_reference, '') FROM invoice WHERE id = ${lit(invoiceId)}`)[0];
  expect(r, `invoice ${invoiceId} is stored`).toBeDefined();
  return { number: r![0]!, state: r![1]!, reference: r![2]!, open: moneyOf(rig, "invoice", invoiceId, "openAmount")?.cents ?? null };
}

// ------------------------------------------------------------------ several companies and currencies (ENT)
/** One ECB rate (contract record fx_rate): `perEuro` units of the currency for 1 EUR, in millionths. */
export function seedRate(rig: Rig, n: number, currency: string, rateDate: string, perEuroMicros: number): string {
  const id = laneId("fxr", n);
  seedV2(rig, "fx_rate", { id, currency, rateDate, perEuro: { micros: perEuroMicros, currency, per: "euro" }, source: "ecb", readAt: `${rateDate}T16:00:00+01:00` });
  return id;
}

/** One supplier bill row of the version 1 `bill` table (a currency other than EUR needs the version 2 change of that table). */
export function seedBill(rig: Rig, b: { n: number; entityId: string; supplierId: string; cents: number; currency?: string; stage?: string; iban: string; dueOn?: string }): string {
  const id = laneId("bill", b.n);
  seedStore(rig, "bill", {
    id, entityId: b.entityId, supplierId: b.supplierId, number: `TMB-${b.n}`, total: { cents: b.cents, currency: b.currency ?? "EUR" }, vat: null, issuedOn: "2026-11-10",
    dueOn: b.dueOn ?? "2026-12-10", iban: b.iban, reference: null, fileKey: `tests/books/${id}.pdf`, source: "upload", stage: b.stage ?? "to_approve", createdBy: PER.marc, createdAt: "2026-11-10T09:00:00+01:00",
  });
  return id;
}

/** One entity row of the version 1 `entity` table, with the version 2 fields given in `extra` (home currency, country). */
export function seedEntity(rig: Rig, n: number, name: string, accounts: Array<{ iban: string; bank: string; label: string }>, extra: Record<string, unknown> = {}): string {
  const id = laneId("ent", n);
  seedStore(rig, "entity", { id, organisationId: ORG, name, mailbox: null, bankAccounts: accounts, approvalThreshold: eur(50000), chaseRemindEveryDays: 5, chaseHandOverAfterDays: 14, createdAt: "2026-11-01T09:00:00+01:00", ...extra });
  return id;
}

/** The demo group's supplier named like `prefix` (version 1 seed). */
export function supplierId(rig: Rig, prefix: string): string {
  const id = rig.sql(`SELECT id FROM supplier WHERE organisation_id = '${ORG}' AND name LIKE '${prefix.replace(/'/g, "''")}%' ORDER BY id LIMIT 1`)[0]?.[0];
  expect(id, `the demo seed holds the supplier ${prefix}`).toBeTruthy();
  return id!;
}
