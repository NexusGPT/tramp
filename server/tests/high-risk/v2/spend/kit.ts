/**
 * Kit of the version 2 spending high-risk tests (lane tests-money-spend; areas EXP, PAY, TRV, BUD, AIC).
 *
 * One spec file per row of section 9 ("High-risk rows") of docs/spec/expenses.md, reimbursements.md, travel.md,
 * budgets.md and ai-cost.md. Each file names its row, and drives the REAL service through the rig of version 1
 * (../../rig.ts: buildApp, the real route files, a scratch database, sign-in by email code).
 *
 * Why every test fails first on the stub: each test opens with `requireServed`, which calls the area's own requests
 * with a missing id; a request whose part has not landed answers 501 not_built (server/src/core/hooks.ts), so the test
 * is red with that answer in its message. After the part lands, the same probes answer anything but 501.
 *
 * Seams used, all named by the contract (docs/CONTRACT-V2.md, docs/DIGEST-V2.md "Seams of the service"):
 * - requests: V2.V2_ROUTES by operationId (method, path, success status); a body is checked against the frozen body
 *   schema of its route once its part freezes it, so a test body that no longer fits fails loudly here;
 * - records: V2.V2_RECORDS (a seeded row first fits its contract schema), table and columns = snake_case (CONTRACT.md
 *   "Stores and columns"); a Money field is `<column>_cents` + `<column>_currency` when the table has those columns;
 * - jobs: server/src/areas/<area>/jobs.ts through loadAreaJobs (server/src/jobs/index.ts);
 * - ports between areas: areaPort(name) (server/src/ports/v2), wrapped to record calls;
 * - mail: the rig's mail sink (rig.ports.mail.sent()).
 * The fixture builders (people, records, movements) are the one place a frozen body may need a change; the
 * assertions are the rows themselves.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { V2 } from "@tramp/contracts";
import { expect, it } from "vitest";
import { loadAreaJobs } from "../../../../src/jobs/index.js";
import { consoleJobLog } from "../../../../src/jobs/context.js";
import { openDatabase } from "../../../../src/core/database.js";
import { areaPort } from "../../../../src/ports/v2/index.js";
import type { AreaPorts } from "../../../../src/ports/v2/index.js";
import { CAMILLE, MARC, RIG_TIMEOUT_MS, SERVER_DIR, TEST_TIMEOUT_MS, expectStatus, freshEmail, startRig } from "../../rig.js";
import type { Answer, Rig, RigOptions, SignedIn } from "../../rig.js";

export { CAMILLE, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, expectStatus, freshEmail, startRig };
export type { Answer, Rig, RigOptions, SignedIn };

/** Lane letters in every id this lane seeds (docs/DIGEST-V2.md "Test id ranges per lane"). */
export const LANE_LETTERS = "testsmoneysp";

/** A seeded id of this lane: `exp_testsmoneysp0001`. */
export function tid(prefix: string, n: number): string {
  return `${prefix}_${LANE_LETTERS}${String(n).padStart(4, "0")}`;
}

/** An id of the right shape that no test ever writes: the control "a record that does not exist". */
export function missingId(prefix: string): string {
  return `${prefix}_zz${LANE_LETTERS}9999`;
}

// ------------------------------------------------------------------ the gate (same rule as the payables kit)

/**
 * GATE. A version 2 route answers 501 not_built until its route file lands (server/src/core/hooks.ts). So that the
 * shared suite stays usable for every other lane, a spec is SKIPPED while one of the version 2 route files it drives
 * is absent, and its skip line names the missing files. With TRAMP_HR_V2=red every spec runs anyway: that is the
 * red-first proof against the stubs. The day the last needed route file lands the spec runs by default, and its area
 * part must turn it green. `needs` holds operationIds (their route file is read from the contract), route file names
 * ("v2-…"), and "dir:<repo path>" for a spec that reads a built folder instead of a route (the phone screens).
 */
export function gate(needs: string[]) {
  const files = new Set<string>();
  const dirs: string[] = [];
  for (const n of needs) {
    if (n.startsWith("dir:")) dirs.push(n.slice(4));
    else files.add(n.startsWith("v2-") ? n : route(n).file);
  }
  const missing = [...files].sort().filter((f) => !existsSync(join(SERVER_DIR, "src", "routes", `${f}.ts`))).map((f) => `server/src/routes/${f}.ts`);
  missing.push(...dirs.filter((d) => !existsSync(`${REPO_DIR}${d}`) || readdirSync(`${REPO_DIR}${d}`).length === 0));
  const skip = missing.length > 0 && process.env.TRAMP_HR_V2 !== "red";
  const why = `waits for ${missing.join(", ")} (TRAMP_HR_V2=red runs it now)`;
  const run = (title: string, opts: { timeout?: number }, fn: () => Promise<void> | void) => {
    if (skip) it.skip(`${title}: ${why}`, () => {});
    else it(title, opts, fn);
  };
  return { skip, missing, it: run };
}

// ------------------------------------------------------------------ requests of the contract

export function route(operationId: string): V2.V2RouteSpec {
  const r = V2.V2_ROUTES.find((x) => x.operationId === operationId);
  if (!r) throw new Error(`no version 2 request named ${operationId} in contracts/src/v2/route-table.ts`);
  return r;
}

export interface CallOptions {
  params?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
}

function pathOf(r: V2.V2RouteSpec, o: CallOptions): string {
  let path = r.path.replace(/\{(\w+)\}/g, (_m, k: string) => {
    const v = o.params?.[k];
    if (v === undefined) throw new Error(`${r.operationId}: path parameter {${k}} not given`);
    return encodeURIComponent(v);
  });
  const q = Object.entries(o.query ?? {})
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  if (q) path += `?${q}`;
  return path;
}

/** Calls a version 2 request by its operationId, as `who` (null: no session). */
export async function call(rig: Rig, who: SignedIn | null, operationId: string, o: CallOptions = {}): Promise<Answer> {
  const r = route(operationId);
  const sendsBody = r.method !== "GET" && r.method !== "DELETE";
  const body = o.body ?? (sendsBody ? {} : undefined);
  if (body !== undefined && r.body !== undefined && r.body !== V2.V2OpenBody) {
    const parsed = r.body.safeParse(body);
    expect(parsed.success, `${operationId}: the test's body no longer fits the frozen body of the contract: ${parsed.success ? "" : JSON.stringify(parsed.error.issues).slice(0, 500)}`).toBe(true);
  }
  return rig.call(r.method, pathOf(r, o), { token: who?.token, ...(body !== undefined ? { body } : {}) });
}

/** The success answer of a request (the status the contract freezes for it), else a red naming what the service said. */
export async function ok<T = Record<string, unknown>>(rig: Rig, who: SignedIn | null, operationId: string, o: CallOptions = {}, what = operationId): Promise<T> {
  const a = await call(rig, who, operationId, o);
  expectStatus(a, route(operationId).status, `${what} (${operationId})`);
  return a.body as T;
}

const STATUS_OF: Record<string, number> = { not_found: 404, not_allowed: 403, conflict: 409, invalid: 400, signed_out: 401, needs_ai_key: 409, upstream_down: 502 };

/** A refusal with this exact code (and its HTTP status from docs/DIGEST-V2.md "Error words"). */
export function expectCode(a: Answer, code: string, what: string): void {
  const got = (a.body as { error?: { code?: string } } | null)?.error?.code;
  expect(`${a.status} ${got}`, `${what}: expected ${STATUS_OF[code]} ${code}, the service answered ${a.status} ${a.text.slice(0, 300)}`).toBe(`${STATUS_OF[code]} ${code}`);
}

/**
 * Each named request is served by its part: called with a missing id (or, for a request without a path id, a GET
 * with no query), it answers anything but 501 not_built. Only GET requests and requests with a path id are probed,
 * so a probe can never change data. This is the first step of every test: it makes the stub's red say WHY.
 */
export async function requireServed(rig: Rig, who: SignedIn | null, operationIds: string[]): Promise<void> {
  for (const op of operationIds) {
    const r = route(op);
    const ids = [...r.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
    if (ids.length === 0 && r.method !== "GET") throw new Error(`requireServed: ${op} has no path id and is not a GET; probe it by a real call instead`);
    const params = Object.fromEntries(ids.map((k) => [k, missingId(prefixOfParam(k))]));
    const a = await call(rig, who, op, { params });
    expect(a.status, `${op} (${r.method} ${r.path}) answered ${a.status} ${a.text.slice(0, 200)}: its part has not landed (server/src/routes/${r.file}.ts)`).not.toBe(501);
  }
}

const PARAM_PREFIX: Record<string, string> = {
  expenseId: "exp", documentId: "doc", payBackId: "pb", batchId: "pbt", repaymentId: "rpy", tripId: "trp", linkId: "tlk",
  lineId: "bdl", budgetId: "bud", limitId: "lim", programId: "prg", personId: "per", entityId: "ent", aiKeyId: "aik",
  spikeId: "aisp", reconciliationId: "airc", flowId: "aflw", taskId: "atsk", policyId: "apol", connectionId: "con",
  cardId: "card", commentId: "cmt", groupId: "pgg", labelId: "ail", priceId: "aipr", briefingId: "aibr", savingId: "aisv",
  id: "id", memoRuleId: "mr", policyCheckId: "pc",
};
function prefixOfParam(name: string): string {
  return PARAM_PREFIX[name] ?? "zz";
}

// ------------------------------------------------------------------ the scratch database

function sqlText(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

function snake(k: string): string {
  return k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

function isMoney(v: unknown): v is { cents: number; currency: string } {
  return typeof v === "object" && v !== null && !Array.isArray(v) && "cents" in v && "currency" in v && Object.keys(v).length <= 3;
}

const REPO_DIR = fileURLToPath(new URL("../../../../../", import.meta.url));

function exampleOf(record: string): Record<string, unknown> {
  return JSON.parse(readFileSync(`${REPO_DIR}contracts/examples/v2/${record}.json`, "utf8")) as Record<string, unknown>;
}

export interface Row {
  record: string;
  values: Record<string, unknown>;
}

/**
 * One version 2 record for a fact that only arrives from outside (a card movement's expense, an imported usage row).
 * It starts from the contract's example, takes `values`, and must fit its contract schema. Pure: no database. Every
 * test builds its rows BEFORE `requireServed`, so a fixture that breaks the contract is red on its own words.
 */
export function row(record: string, values: Record<string, unknown>): Row {
  const schema = (V2.V2_RECORDS as Record<string, { safeParse(v: unknown): { success: boolean; data?: unknown; error?: { issues: unknown } } }>)[record];
  if (!schema) throw new Error(`row: ${record} is not a version 2 record of the contract`);
  const parsed = schema.safeParse({ ...exampleOf(record), ...values });
  expect(parsed.success, `row ${record}: the fixture must fit its contract schema: ${JSON.stringify(parsed.error?.issues ?? "").slice(0, 500)}`).toBe(true);
  return { record, values: parsed.data as Record<string, unknown> };
}

/** Writes rows into their tables (table and columns: snake_case of the record and its fields). Answers the ids. */
export function insert(rig: Rig, ...rows: Row[]): string[] {
  return rows.map((r) => insertOne(rig, r));
}

function insertOne(rig: Rig, r: Row): string {
  const { record } = r;
  let row = r.values;
  if (row.entityId === ENTITY_OF_MOVEMENT) {
    const e = rig.sql(`SELECT entity_id FROM movement WHERE id = ${sqlText(String(row.movementId))}`)[0]?.[0];
    if (!e) throw new Error(`insert ${record}: movement ${String(row.movementId)} is not seeded, so its entity is unknown`);
    row = { ...row, entityId: e };
  }
  if (row.entityId === ENTITY_OF_PAYEE) {
    const p = sqlText(String(row.payeePersonId));
    const e = rig.sql(`SELECT entity_id FROM person_entity WHERE person_id = ${p} ORDER BY entity_id LIMIT 1`)[0]?.[0]
      ?? rig.sql(`SELECT id FROM entity WHERE organisation_id = ${sqlText(String(row.organisationId))} ORDER BY id LIMIT 1`)[0]?.[0];
    if (!e) throw new Error(`insert ${record}: no entity for payee ${String(row.payeePersonId)}`);
    row = { ...row, entityId: e };
  }
  const cols = rig.sql(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${sqlText(record)}`);
  if (cols.length === 0) throw new Error(`insert: table ${record} does not exist: the version 2 migration (server/migrations/0003_v2*.sql, lane db-v2) is not on this database`);
  const type = new Map(cols.map(([n, t]) => [n!, t!]));
  const names: string[] = [];
  const values_: string[] = [];
  for (const [k, v] of Object.entries(row)) {
    const c = snake(k);
    if (isMoney(v) && type.has(`${c}_cents`)) {
      names.push(`${c}_cents`, `${c}_currency`);
      values_.push(String(v.cents), sqlText(v.currency));
      continue;
    }
    if (typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as { micros?: unknown }).micros === "number" && type.has(`${c}_micros`)) {
      // A Rate is x_micros + x_currency + x_per (docs/CONTRACT.md).
      const r = v as { micros: number; currency: string; per: string };
      names.push(`${c}_micros`, `${c}_currency`, `${c}_per`);
      values_.push(String(r.micros), sqlText(r.currency), sqlText(r.per));
      continue;
    }
    const t = type.get(c);
    if (t === undefined) {
      if (v === null) continue;
      throw new Error(`insert ${record}: the table has no column ${c} for the contract field ${k}`);
    }
    names.push(c);
    values_.push(sqlValue(v, t));
  }
  rig.sql(`INSERT INTO ${record} (${names.join(", ")}) VALUES (${values_.join(", ")})`);
  return String(row.id);
}

function sqlValue(v: unknown, columnType: string): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return sqlText(v);
  if (Array.isArray(v) && columnType === "ARRAY") return `ARRAY[${v.map((x) => sqlText(String(x))).join(", ")}]::text[]`;
  return `${sqlText(JSON.stringify(v))}::jsonb`;
}

/**
 * A row of a store the area file defines in its section 5 but the contract has no schema for yet (docs/CONTRACT-V2.md
 * "Known gaps": `bank_card`, `spend_limit`, `ai_key`…). Columns are the area file's own column names.
 */
export function insertStore(rig: Rig, table: string, columns: Record<string, string | number | boolean | null>): void {
  const exists = rig.sql(`SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ${sqlText(table)}`);
  if (exists[0]?.[0] !== "1") throw new Error(`insertStore: the store ${table} has no table yet (an area store with no contract schema: docs/CONTRACT-V2.md "Known gaps")`);
  const names = Object.keys(columns);
  const vals = names.map((n) => sqlValue(columns[n], "text"));
  rig.sql(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${vals.join(", ")})`);
}

/** Text of every row of a table, one string per row (row_to_json). For "this text is nowhere" checks. */
export function rowsText(rig: Rig, table: string): string[] {
  const exists = rig.sql(`SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ${sqlText(table)}`);
  if (exists[0]?.[0] !== "1") throw new Error(`table ${table} does not exist on the scratch database`);
  return rig.sql(`SELECT row_to_json(t)::text FROM ${table} t`).map((r) => r[0] ?? "");
}

/** Every text value of every public table that holds `needle` (the whole database, for "stored nowhere" checks). */
export function tablesHolding(rig: Rig, needle: string): string[] {
  const tables = rig.sql(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`).map((r) => r[0]!);
  return tables.filter((t) => Number(rig.sql(`SELECT count(*) FROM ${t} x WHERE row_to_json(x)::text LIKE ${sqlText(`%${needle}%`)}`)[0]?.[0] ?? 0) > 0);
}

export function countOf(rig: Rig, query: string): number {
  return Number(rig.sql(query)[0]?.[0] ?? Number.NaN);
}

export function lit(s: string): string {
  return sqlText(s);
}

// ------------------------------------------------------------------ people and entities of the demo group

/** The id of an entity of the demo seed by its name ("Centre Aurore"), as the finance lead sees it. */
export function entityId(lead: SignedIn, name: string): string {
  const e = lead.me.entitiesInScope.find((x) => x.name === name);
  expect(e, `the demo seed holds ${name}`).toBeDefined();
  return e!.id;
}

/** Invites a person (version 1 invitePerson) and signs them in. `entities` empty: the whole organisation. */
export async function person(rig: Rig, lead: SignedIn, name: string, role: "member" | "finance_lead" | "accountant", entities: string[] = []): Promise<SignedIn> {
  const access =
    role === "member"
      ? { role, scope: entities.length ? { kind: "entities", entityIds: entities } : { kind: "organisation" } }
      : { role, scope: { kind: "organisation" } };
  const local = name.split(" ")[0]!.normalize("NFD").replace(/[^A-Za-z]/g, "").toLowerCase();
  return rig.invite(lead, { name, email: freshEmail(local), access });
}

/** A finance lead of a second organisation (version 1 createOrganisation). */
export async function otherOrganisation(rig: Rig, label: string): Promise<SignedIn> {
  return rig.signUp({ email: freshEmail(`other-${label}`), personName: "Olivia Other", organisationName: `Other Group ${label}`, firstEntityName: "Other Centre" });
}

/** A bank movement as the bank adapter writes it (version 1 table `movement`), on the entity's first account. */
export function seedMovement(rig: Rig, n: number, m: { entityId: string; date: string; direction: "in" | "out"; cents: number; counterparty: string; reference?: string | null }): string {
  const iban = rig.sql(`SELECT bank_accounts->0->>'iban' FROM entity WHERE id = ${sqlText(m.entityId)}`)[0]?.[0];
  expect(iban, `entity ${m.entityId} has a bank account`).toBeTruthy();
  const id = tid("mv", n);
  rig.sql(
    `INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, amount_currency, counterparty, reference, bank_id) VALUES (${sqlText(id)}, ${sqlText(m.entityId)}, ${sqlText(iban!)}, ${sqlText(m.date)}, ${sqlText(m.direction)}, ${m.cents}, 'EUR', ${sqlText(m.counterparty)}, ${m.reference ? sqlText(m.reference) : "NULL"}, ${sqlText(`tms-${id}`)})`,
  );
  return id;
}

// ------------------------------------------------------------------ jobs and ports of the parts

/** Runs every job of one area folder once at `today` (server/src/areas/<area>/jobs.ts). */
export async function runAreaJobs(rig: Rig, area: string, today: string): Promise<number> {
  const jobs = (await loadAreaJobs()).filter((j) => j.area === area);
  expect(jobs.length, `the area ${area} has no job yet (server/src/areas/${area}/jobs.ts): its part has not landed`).toBeGreaterThan(0);
  const db = openDatabase(rig.env, (m, e) => console.error(m, e));
  expect(db, "the rig has a database").not.toBeNull();
  for (const j of jobs) await j.run({ db: db!, ports: rig.ports, log: consoleJobLog }, { today, now: `${today}T08:00:00+01:00` });
  return jobs.length;
}

/**
 * Records every call of one method of an area port (docs/DIGEST-V2.md "Ports between areas") and lets it through.
 * 501 not_built (a thrown ApiFailure) until the owning part registers the port.
 */
export function recordPort<K extends keyof AreaPorts, M extends keyof AreaPorts[K]>(name: K, method: M): unknown[] {
  const calls: unknown[] = [];
  let impl: AreaPorts[K];
  try {
    impl = areaPort(name) as AreaPorts[K];
  } catch {
    // Not registered: nothing can go through this port, so the record stays empty (a "nothing was sent" check holds).
    return calls;
  }
  const original = impl[method] as unknown as (input: unknown) => Promise<unknown>;
  (impl as Record<M, unknown>)[method] = (async (input: unknown) => {
    calls.push(input);
    return original.call(impl, input);
  }) as unknown;
  return calls;
}

export const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/** Starts the rig on the demo seed of 17 Nov 2026 (Aurore, Lumen, Cobalt; Camille, Marc). */
export async function startSpendRig(name: string, extra: Partial<RigOptions> = {}): Promise<Rig> {
  return startRig({ name, seed: true, ...extra });
}

export interface Group {
  marc: SignedIn;
  camille: SignedIn;
  org: string;
  aurore: string;
  lumen: string;
  cobalt: string;
}

/** Marc (finance lead, whole group) and Camille (member, Aurore) signed in, with the ids of the three centres. */
export async function group(rig: Rig): Promise<Group> {
  const marc = await rig.signIn(MARC);
  const camille = await rig.signIn(CAMILLE);
  return { marc, camille, org: marc.me.organisation.id, aurore: entityId(marc, "Centre Aurore"), lumen: entityId(marc, "Centre Lumen"), cobalt: entityId(marc, "Centre Cobalt") };
}

/** An expense of a card movement (expenses.md section 5); every optional column empty unless given. */
/** Stands for "the entity of the row's movement"; insert() reads it from the movement (an expense's entity is its movement's).
 * It has the shape of an entity id, because row() checks the fixture against the contract before insert() swaps it. */
export const ENTITY_OF_MOVEMENT = "ent_ofthemovement";
/** Stands for "the payee's entity": insert() reads the payee's first entity (person_entity), else the organisation's first. */
export const ENTITY_OF_PAYEE = "ent_ofthepayee";

export function expenseRow(n: number, org: string, movementId: string, spender: string, extra: Record<string, unknown> = {}): Row {
  return row("expense", {
    id: tid("exp", n), organisationId: org, entityId: ENTITY_OF_MOVEMENT, movementId, spenderPersonId: spender, bankCardId: null, spendLimitId: null, budgetLineId: null,
    memo: null, memoSource: null, state: "to_complete", verdict: null, clearedByAi: false, submittedAt: null, syncedAt: null, changedAfterSync: false, ...extra,
  });
}

/** Published example IBANs with a valid checksum (Belgian bank documentation), never a real person's account. */
export const IBAN_A = "BE71096123456769";
export const IBAN_B = "BE68539007547034";

/** The flow and the waiting task of a subject (approvals.md records), read from the scratch database. */
export function waitingTask(rig: Rig, subjectId: string): { flowId: string; taskId: string } {
  const r = rig.sql(`SELECT f.id, t.id FROM approval_flow f JOIN approval_task t ON t.flow_id = f.id WHERE f.subject_id = ${sqlText(subjectId)} AND t.state = 'waiting' ORDER BY t.position LIMIT 1`)[0];
  expect(r, `a waiting approval task for ${subjectId}`).toBeDefined();
  return { flowId: r![0]!, taskId: r![1]! };
}

/** A pay-back made the way a person makes one: created, submitted, and approved by `approver` step by step. */
export async function approvedPayBack(rig: Rig, payee: SignedIn, approver: SignedIn, cents: number, merchant: string, receiptKey: string): Promise<string> {
  const pb = await ok<{ id: string }>(rig, payee, "createPayBack", { body: { kind: "purchase", values: { merchant, amount: { cents, currency: "EUR" }, purchaseDate: "2026-11-12", note: null }, receipts: [fileOf(receiptKey)] } }, `${merchant}: create the pay-back`);
  await ok(rig, payee, "submitPayBack", { params: { payBackId: pb.id } }, `${merchant}: submit it`);
  for (let step = 0; step < 3; step++) {
    const state = rig.sql(`SELECT state FROM pay_back WHERE id = ${sqlText(pb.id)}`)[0]?.[0];
    if (state === "approved") break;
    const { flowId, taskId } = waitingTask(rig, pb.id);
    await ok(rig, approver, "approveItem", { params: { flowId }, body: { taskId, warningsShown: [], checklistTicked: [], asException: false, reason: null } }, `${merchant}: approval step ${step + 1}`);
  }
  expect(rig.sql(`SELECT state FROM pay_back WHERE id = ${sqlText(pb.id)}`)[0]?.[0], `${merchant}: the pay-back is approved`).toBe("approved");
  return pb.id;
}

/** The bytes of a reader fixture of the rig (`tramp-high-risk-fixture:<key>`), as an UploadedFile. */
export function fileOf(key: string) {
  return { fileName: `${key}.jpg`, contentType: "image/jpeg" as const, contentBase64: Buffer.from(`tramp-high-risk-fixture:${key}`, "utf8").toString("base64") };
}

/** Aurore's pay-backs are approved by a finance lead in one step (reimbursements.md section 7, `approver_rule`). */
export async function financeLeadApproves(rig: Rig, g: Group): Promise<void> {
  await ok(rig, g.marc, "setPayBackSettings", { params: { entityId: g.aurore }, body: { payBacksEnabled: true, purchaseEnabled: true, approverRule: "finance_lead" } }, "Aurore: pay-backs approved by a finance lead");
}

/** The open pay-back batches of an entity after the pay-back jobs run on `today`. */
export async function batchesAfterJob(rig: Rig, g: Group, today: string): Promise<Array<Record<string, unknown> & { id: string }>> {
  await runAreaJobs(rig, "pay-backs", today);
  const list = await ok<{ items: Array<Record<string, unknown> & { id: string }> }>(rig, g.marc, "listPayBackBatches", { query: { entityId: g.aurore } }, "list Aurore's batches");
  return list.items;
}

/**
 * A mail that reached an entity's intake address, as extension.md's mailbox read records it (`intake_mail`), on the
 * entity's own mailbox connection of the demo seed. The contract names no inbound mail seam, so a test writes the row.
 * Its intake address id uses the contract's prefix `iad_` (extension.md section 5 writes `ina_`).
 * KNOWN GAP (handed back): the contract's `intake_mail.outcome` refuses null, so a mail that is received but not yet
 * read cannot be written; `row()` fails here naming `outcome` until an inbound mail seam (or a nullable outcome)
 * exists. Tests build this row only AFTER `requireServed`, so their red on the stub stays the 501.
 */
export function mailRow(rig: Rig, n: number, org: string, entityId: string, m: { purpose: string; sender: string; subject: string }): Row {
  const con = rig.sql(`SELECT id FROM connection c WHERE entity_id = ${sqlText(entityId)} ORDER BY (row_to_json(c)::text ILIKE '%mail%') DESC, id LIMIT 1`)[0]?.[0];
  expect(con, `the demo seed holds a connection of ${entityId}`).toBeTruthy();
  return row("intake_mail", {
    id: tid("iml", n), organisationId: org, connectionId: con, intakeAddressId: tid("ina", n), entityId, purpose: m.purpose, address: "aurore@centres-example.test",
    messageId: `<tms-${n}@mail.example>`, inReplyTo: null, receivedAt: "2026-11-17T08:00:00+01:00", sender: m.sender, subject: m.subject, outcome: null, reason: null,
    billIds: [], madeIds: [], skippedFiles: [], replyState: null,
  });
}

/** Writes the intake address the mail names (extension.md `intake_address`, no contract schema), then the mail. */
export function insertMail(rig: Rig, mail: Row): void {
  const v = mail.values as Record<string, unknown>;
  // One intake address per (organisation, address): a second mail to the same address reuses the first one's row.
  const address = String(v.address).replace(/'/g, "''");
  const existing = rig.sql(`SELECT id FROM intake_address WHERE organisation_id = ${lit(String(v.organisationId))} AND lower(address) = lower('${address}') AND coalesce(route_value, '') = ''`)[0]?.[0];
  if (existing !== undefined && existing !== "") {
    v.intakeAddressId = existing;
    insert(rig, mail);
    return;
  }
  insertStore(rig, "intake_address", { id: String(v.intakeAddressId), organisation_id: String(v.organisationId), entity_id: String(v.entityId), purpose: String(v.purpose), address: String(v.address), connection_id: String(v.connectionId), route: "alias", state: "receiving", created_by: String(v.createdBy ?? "per_marc0001") /* the seed's Marc (seed/data/group.ts MARC): created_by references person */ });
  insert(rig, mail);
}

/** A pay-back (reimbursements.md section 5); every optional column empty unless given. */
export function payBackRow(n: number, org: string, payee: string, cents: number, extra: Record<string, unknown> = {}): Row {
  return row("pay_back", {
    id: tid("pb", n), organisationId: org, entityId: ENTITY_OF_PAYEE, kind: "purchase", state: "pending", payeePersonId: payee, submittedBy: payee, merchant: "Brasserie du Parc",
    amount: { cents, currency: "EUR" }, payoutAmount: { cents, currency: "EUR" }, rateId: null, purchaseDate: "2026-11-12", note: null, budgetLineId: null,
    spendLimitId: null, groupId: null, source: "form", personalBankRef: null, paymentOrderId: null, submittedAt: "2026-11-13T09:00:00+01:00",
    approvedAt: null, paidAt: null, accountingDate: null, syncState: "not_ready", ...extra,
  });
}
