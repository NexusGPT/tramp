/**
 * server-core (docs/lanes/server-core.brief.md "Done when"): the checks every call passes, proven on the REAL
 * service (buildApp with the route files of this tree) over a throwaway Postgres this file starts and stops itself,
 * migrated with the real 0001 and 0002 files. A 401, a scope 404 or a role 403 is server-core refusing a call;
 * anything else means the call went THROUGH server-core (passedCore).
 *
 * Isolation: a call that passes the core may WRITE (a built use case signs out, removes a person, approves, pays).
 * So every probing call starts from the same data: the tables are emptied and the record loaded again, then a
 * fresh session is opened for the caller (probe()). No check depends on what another call wrote. The battery runs
 * twice: on the route files of this tree, and on stand-ins that damage the data on every call they serve
 * (sessions deleted, people removed, bills paid), which is what a missing reset would expose.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RIGHTS, ROUTE_FILES, ROUTES, routeKey } from "@tramp/contracts";
import type { RouteSpec } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { connectionDirectoryOf, endSession, INPUT_ID_RULES, NOT_FOUND_MESSAGE, openDatabase, openSessionFor, WRITE_RECORDS } from "../src/core/index.js";
import type { CoreDatabase } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import type { ServerEnv } from "../src/ports/env.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

// ---------- the record: three invented organisations (every IBAN fails the bank check digit) ----------
type Ids = Record<"entityId" | "movementId" | "documentId" | "pairId" | "duplicateId" | "billId" | "supplierId" | "personId" | "connectionId", string>;
const setOf = (p: string, entityId: string, supplierId: string, personId: string, connectionId: string): Ids => ({
  entityId, movementId: `mv_${p}m1`, documentId: `doc_${p}d1`, pairId: `pair_${p}p1`, duplicateId: `dup_${p}du1`, billId: `bill_${p}bi1`, supplierId, personId, connectionId,
});
const IDS = {
  aurore: setOf("aurore", "ent_aurore0001", "sup_groupsup01", "per_camille001", "con_aurorebank"),
  // what Camille may not see: a Lumen record of her own group, or a supplier and a person of another organisation
  lumen: setOf("lumen", "ent_lumen00001", "sup_bureausup1", "per_bob0000001", "con_lumenmail"),
  bureau: setOf("bureau", "ent_bureau0001", "sup_bureausup1", "per_bob0000001", "con_bureaubank"),
  atelier: setOf("atelier", "ent_atelier001", "sup_ateliersup1", "per_mia0000001", "con_atelierbank"),
};
const OTHER_ORG = IDS.bureau;
const MISSING = setOf("zz00000000", "ent_zz00000000ms", "sup_zz00000000ms", "per_zz00000000ms", "con_zz00000000ms");
const IBAN = "BE71 0961 2345 6760";

function recordsSql(p: string, ids: Ids, link: { kind: string; provider: string; cred: string | null; iban: string | null }): string {
  const t = "'2026-11-01T10:00:00+01:00'";
  return `
INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, bank_id) VALUES
  ('${ids.movementId}', '${ids.entityId}', '${IBAN}', '2026-10-17', 'out', 173140, 'Garage Test ${p}', '${p}-1'),
  ('mv_${p}m2', '${ids.entityId}', '${IBAN}', '2026-10-18', 'out', 173140, 'Garage Test ${p}', '${p}-2');
INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, created_at) VALUES ('${ids.documentId}', '${ids.entityId}', 'k/${p}', 'a.jpg', 'image/jpeg', 'photo', ${t});
INSERT INTO pair (id, entity_id, movement_id, document_id, rule, state, created_at) VALUES ('${ids.pairId}', '${ids.entityId}', '${ids.movementId}', '${ids.documentId}', 'rule a', 'uncertain', ${t});
INSERT INTO duplicate (id, entity_id, first_movement_id, second_movement_id, shared_fields) VALUES ('${ids.duplicateId}', '${ids.entityId}', '${ids.movementId}', 'mv_${p}m2', ARRAY['supplier','amount']);
INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, due_on, iban, file_key, source, stage, created_at) VALUES ('${ids.billId}', '${ids.entityId}', '${ids.supplierId}', 'F-${p}', 60000, '2026-12-10', '${IBAN}', 'k/b${p}', 'photo', 'to_approve', ${t});
INSERT INTO connection (id, entity_id, kind, provider, state, label, nexus_credential_id, bank_account_iban) VALUES ('${ids.connectionId}', '${ids.entityId}', '${link.kind}', '${link.provider}', 'connected', '${p}', ${link.cred === null ? "NULL" : `'${link.cred}'`}, ${link.iban === null ? "NULL" : `'${link.iban}'`});`;
}
const person = (id: string, org: string, name: string, status: string, role: string, whole: boolean) =>
  `('${id}', '${org}', '${name}', '${name.toLowerCase()}@tramp-core.example', '${status}', '${role}', ${whole}, '2026-11-01T09:00:00+01:00')`;
const SEED_SQL = `
INSERT INTO organisation (id, name, has_subsidiaries, created_at) VALUES ('org_group00001', 'Groupe Test', true, now()), ('org_bureau0001', 'Bureau Test', false, now()), ('org_atelier001', 'Atelier Test', false, now());
INSERT INTO entity (id, organisation_id, name, mailbox, created_at) VALUES
  ('ent_aurore0001', 'org_group00001', 'Centre Aurore', 'aurore@tramp-core.example', '2026-01-01'), ('ent_lumen00001', 'org_group00001', 'Centre Lumen', 'lumen@tramp-core.example', '2026-01-02'),
  ('ent_bureau0001', 'org_bureau0001', 'Bureau Test', NULL, '2026-01-01'), ('ent_atelier001', 'org_atelier001', 'Atelier Test', NULL, '2026-01-01');
INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
  ${person("per_camille001", "org_group00001", "Camille", "active", "member", false)}, ${person("per_sofia00001", "org_group00001", "Sofia", "active", "member", false)},
  ${person("per_marc000001", "org_group00001", "Marc", "active", "finance_lead", true)}, ${person("per_alice00001", "org_group00001", "Alice", "active", "accountant", true)},
  ${person("per_bob0000001", "org_bureau0001", "Bob", "active", "finance_lead", true)},
  ${person("per_mia0000001", "org_atelier001", "Mia", "active", "member", true)}, ${person("per_ann0000001", "org_atelier001", "Ann", "active", "accountant", true)},
  ${person("per_ivo0000001", "org_atelier001", "Ivo", "invited", "member", true)}, ${person("per_rex0000001", "org_atelier001", "Rex", "removed", "member", true)};
INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ('per_camille001', 'ent_aurore0001', 'org_group00001'), ('per_sofia00001', 'ent_lumen00001', 'org_group00001');
INSERT INTO supplier (id, organisation_id, name) VALUES ('sup_groupsup01', 'org_group00001', 'Garage Test'), ('sup_bureausup1', 'org_bureau0001', 'Papeterie Test'), ('sup_ateliersup1', 'org_atelier001', 'Bois Test');
${recordsSql("aurore", IDS.aurore, { kind: "bank", provider: "kbc", cred: "cred-aurore-bank", iban: "BE71096123456760" })}
INSERT INTO connection (id, entity_id, kind, provider, state, label, nexus_credential_id) VALUES ('con_auroremail', 'ent_aurore0001', 'mailbox', 'outlook', 'connected', 'aurore@', 'cred-aurore-mail');
${recordsSql("lumen", IDS.lumen, { kind: "mailbox", provider: "gmail", cred: null, iban: null })}
${recordsSql("bureau", IDS.bureau, { kind: "bank", provider: "ing", cred: "cred-bureau-bank", iban: "BE62510007547060" })}
${recordsSql("atelier", IDS.atelier, { kind: "bank", provider: "belfius", cred: null, iban: null })}`;

// ---------- one valid call per route, built from the route table ----------
const FILE = { fileName: "a.jpg", contentType: "image/jpeg", contentBase64: "dGVzdA==" };
const BODY: Record<string, (i: Ids) => unknown> = {
  updateOrganisation: () => ({ name: "Nouveau nom" }),
  addEntity: () => ({ name: "Centre Neuf", mailbox: null }),
  addDocument: () => ({ source: "photo", file: FILE }),
  matchMovement: (i) => ({ documentId: i.documentId, acceptDifferences: [] }),
  setReason: () => ({ code: "lost", note: null }),
  decideReason: () => ({ decision: "approved" }),
  draftRequest: (i) => ({ movementId: i.movementId }),
  sendRequest: (i) => ({ movementId: i.movementId, to: "supplier@tramp-core.example", subject: "s", body: "b", tapToken: "t".repeat(16) }),
  decideDuplicate: () => ({ verdict: "two_purchases" }),
  addBill: (i) => ({ entityId: i.entityId, source: "photo", file: FILE }),
  correctBill: (i) => ({ supplierId: i.supplierId }),
  approveBill: () => ({ warningsShown: [] }),
  rejectBill: () => ({ reason: "not ours" }),
  createPaymentOrder: () => ({}),
  updateRules: () => ({ remindEveryDays: 2 }),
  invitePerson: (i) => ({ name: "Nina", email: "nina@tramp-core.example", access: { role: "member", scope: { kind: "entities", entityIds: [i.entityId] } }, jobTitle: null }),
  startConnection: (i) => ({ entityId: i.entityId, kind: "bank", provider: "kbc" }),
  registerDevice: () => ({ deviceId: "phone-1", pushToken: "a".repeat(64), platform: "ios", environment: "sandbox" }),
};
function inputOf(r: RouteSpec, ids: Ids): { url: string; body: unknown } {
  const values: Record<string, string> = { ...ids, month: "2026-11", key: "a/b.pdf" };
  let url = r.path.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? k);
  if (r.query && "entityId" in r.query.shape) url += `?entityId=${ids.entityId}`;
  return { url, body: BODY[r.operationId]?.(ids) ?? (r.body ? {} : undefined) };
}

/** Every key ending in Id or Ids that a route TAKES (path, query, body at any depth), read from the contract's schemas. */
type ZodLike = { _zod: { def: Record<string, unknown> } };
function keysOf(s: unknown, out: Set<string>): void {
  const def = (s as ZodLike)._zod.def;
  if (def.type === "object") for (const [k, v] of Object.entries(def.shape as Record<string, unknown>)) (out.add(k), keysOf(v, out));
  else if (def.type === "union") for (const o of def.options as unknown[]) keysOf(o, out);
  else if (def.type === "array") keysOf(def.element, out);
  else if (def.type === "pipe") keysOf(def.in, out);
  else if ("innerType" in def) keysOf(def.innerType, out);
}
function idKeysOfRoute(r: RouteSpec): string[] {
  const out = new Set<string>();
  for (const s of [r.params, r.query, r.body]) if (s) keysOf(s, out);
  return [...out].filter((k) => /Ids?$/.test(k));
}

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const SRC = join(SERVER, "src");
const LOOP_TIMEOUT_MS = 300_000;
let pg: LocalPostgres;
let env: ServerEnv;
let db: CoreDatabase;
let filesDir: string;
let standIns: string;
let tables: string[] = [];
const apps: Record<"tree" | "standIns", FastifyInstance | null> = { tree: null, standIns: null };
const appOf = (mode: keyof typeof apps): FastifyInstance => {
  const a = apps[mode];
  if (a === null) throw new Error(`app ${mode} not built`);
  return a;
};

type Answer = { status: number; text: string; code: string | undefined };
async function call(app: FastifyInstance, method: string, url: string, token?: string, body?: unknown): Promise<Answer> {
  const res = await app.inject({ method: method as "GET", url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(body === undefined ? {} : { payload: body as object }) });
  // a body is parsed only when it is JSON (GET /payments/done answers an HTML page)
  const json = String(res.headers["content-type"] ?? "").includes("json");
  return { status: res.statusCode, text: res.body, code: json ? (JSON.parse(res.body || "{}") as { error?: { code?: string } }).error?.code : undefined };
}
/**
 * The core let the call through: no 401 and no role refusal. A role refusal is the core's own body ("the role … may
 * not …"); a use case's own business 403 passes the core. A built use case may answer 200, 400, 403, 404 or 409; a stub 501.
 */
const passedCore = (a: { status: number; text: string }) => a.status !== 401 && !(a.status === 403 && a.text.includes('"message":"the role '));
/** The core's own role refusal (requireRight), never a use case's business 403. */
const roleRefused = (a: { status: number; text: string }) => a.status === 403 && a.text.includes('"message":"the role ');
const sql = async (text: string, values: unknown[] = []) => (await db.pool.query(text, values)).rows as Array<Record<string, unknown>>;
const session = async (email: string, name = "Test") => {
  const s = await openSessionFor(db, makeClock(env), { email, name });
  if (s === null) throw new Error(`no session for ${email}`);
  return s.token;
};
const sessionOf = (who: string) => session(`${who}@tramp-core.example`);

/** Every table emptied (sign-in tables and event_log included: TRUNCATE is allowed on it), then the record loaded again. */
async function resetData(): Promise<void> {
  await db.pool.query(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE;\n${SEED_SQL}`);
}
/** ONE independent call: fresh data, a fresh session for `who` (none when undefined), then the route. */
async function probe(app: FastifyInstance, r: RouteSpec, ids: Ids, who?: string): Promise<Answer> {
  await resetData();
  const token = who === undefined ? undefined : await sessionOf(who);
  const i = inputOf(r, ids);
  return call(app, r.method, i.url, token, i.body);
}

/** Stand-in route files: every route they serve damages the data a later call would need, then answers 409. */
function writeStandIns(dir: string): void {
  const damage = `DELETE FROM "session"; DELETE FROM person_entity; UPDATE person SET status = 'removed'; UPDATE bill SET stage = 'paid'`;
  for (const file of ROUTE_FILES) {
    if (file === "health" || file === "openapi" || file === "files") continue;
    const keys = ROUTES.filter((r) => r.file === file).map((r) => routeKey(r));
    writeFileSync(
      join(dir, `${file}.ts`),
      `import { ctxOf, dbOf } from ${JSON.stringify(join(SRC, "core/index.js"))};
import { ApiFailure } from ${JSON.stringify(join(SRC, "ports/http.js"))};
async function damage(q) {
  await dbOf(ctxOf(q)).pool.query(${JSON.stringify(damage)});
  throw new ApiFailure("conflict", "stand-in: the data was changed");
}
export default (r) => { for (const key of ${JSON.stringify(keys)}) r.serve(key, damage); };\n`,
    );
  }
}

const sessionRoutes = () => ROUTES.filter((r) => r.auth === "session");
const routesWithIds = () => sessionRoutes().filter((r) => idKeysOfRoute(r).some((k) => k !== "deviceId"));
const route = (op: string): RouteSpec => {
  const r = ROUTES.find((x) => x.operationId === op);
  if (!r) throw new Error(`no route ${op}`);
  return r;
};

describe.skipIf(!postgresAvailable())("server-core on a throwaway Postgres", () => {
  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("core");
    pg.migrate("core"); // every migration: version 2 areas answer some version 1 calls
    filesDir = mkdtempSync(join(tmpdir(), "tramp-core-files-"));
    env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url("core"), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: filesDir });
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    tables = (await sql(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migration' ORDER BY tablename`)).map((r) => String(r.tablename));
    // inside server/ so that the stand-ins' imports resolve like the route files'; removed in afterAll
    standIns = mkdtempSync(join(SERVER, ".server-core-standins-"));
    writeStandIns(standIns);
    apps.tree = (await buildApp({ env, ports: buildPorts(env) })).app;
    apps.standIns = (await buildApp({ env, ports: buildPorts(env), routesDir: standIns })).app;
  }, 120_000);
  // stopping the throwaway Postgres can take over 10 s while other lanes' databases load this machine
  afterAll(async () => {
    await apps.tree?.close();
    await apps.standIns?.close();
    await db?.close();
    pg?.stop();
    if (standIns) rmSync(standIns, { recursive: true, force: true });
    if (filesDir) rmSync(filesDir, { recursive: true, force: true });
  }, 120_000);

  it("CORE-001 every session route answers 401 signed_out with no session or a bad token; open routes never 401", { timeout: LOOP_TIMEOUT_MS }, async () => {
    expect(sessionRoutes().length).toBeGreaterThan(30);
    for (const mode of ["tree", "standIns"] as const) {
      for (const r of sessionRoutes()) {
        for (const token of [undefined, "not-a-real-session-token-000000", "x".repeat(32)]) {
          const i = inputOf(r, IDS.aurore);
          const a = await call(appOf(mode), r.method, i.url, token, i.body);
          expect.soft(`${r.operationId} ${a.status} ${a.code}`, `${mode}: ${r.method} ${r.path}`).toBe(`${r.operationId} 401 signed_out`);
        }
      }
    }
    for (const r of ROUTES.filter((x) => x.auth === "open")) expect.soft((await probe(appOf("tree"), r, IDS.aurore)).status, r.operationId).not.toBe(401);
    expect((await call(appOf("tree"), "GET", "/health")).status).toBe(200);
    expect((await call(appOf("tree"), "GET", "/openapi.json")).status).toBe(200);
  });

  describe.each([
    { mode: "tree" as const, label: "the route files of this tree" },
    { mode: "standIns" as const, label: "stand-ins that damage the data on every call" },
  ])("served by $label", ({ mode }) => {
    it("CORE-002 a live session passes the check on every session route (the use case is reached)", { timeout: LOOP_TIMEOUT_MS }, async () => {
      for (const r of sessionRoutes()) {
        const a = await probe(appOf(mode), r, IDS.aurore, "marc");
        expect.soft(passedCore(a), `${r.operationId} ${a.status} ${a.text}`).toBe(true);
      }
    });

    it("CORE-003 Camille (member of Aurore) asking for any Lumen record gets the body of a record that does not exist", { timeout: LOOP_TIMEOUT_MS }, async () => {
      expect(routesWithIds().length).toBeGreaterThan(20);
      for (const r of routesWithIds()) {
        const lumen = await probe(appOf(mode), r, IDS.lumen, "camille");
        const missing = await probe(appOf(mode), r, MISSING, "camille");
        const own = await probe(appOf(mode), r, IDS.aurore, "camille");
        expect.soft(`${lumen.status} ${lumen.text}`, `${r.operationId}: Lumen`).toBe(`404 {"error":{"code":"not_found","message":"${NOT_FOUND_MESSAGE}"}}`);
        expect.soft(lumen.text, `${r.operationId}: same body as missing`).toBe(missing.text);
        expect.soft(own.text, `${r.operationId}: control, her own Aurore record passes scope`).not.toContain(NOT_FOUND_MESSAGE);
        expect.soft(own.status, `${r.operationId}: control, she is signed in`).not.toBe(401);
      }
    });

    it("CORE-004 a person of another organisation gets not_found for every record of the group, even as finance lead", { timeout: LOOP_TIMEOUT_MS }, async () => {
      for (const r of routesWithIds()) {
        const group = await probe(appOf(mode), r, IDS.aurore, "bob");
        expect.soft(`${group.status} ${group.text}`, `${r.operationId}: Bob on the group`).toBe(`404 {"error":{"code":"not_found","message":"${NOT_FOUND_MESSAGE}"}}`);
        const own = await probe(appOf(mode), r, OTHER_ORG, "bob");
        expect.soft(passedCore(own) && !own.text.includes(NOT_FOUND_MESSAGE), `${r.operationId}: control, Bob's own ${own.status} ${own.text}`).toBe(true);
      }
      const people = await probe(appOf(mode), route("listPeople"), OTHER_ORG, "bob");
      expect(passedCore(people), "a list without ids reaches the use case, which filters on the organisation").toBe(true);
    });

    it("CORE-005 rights follow RIGHTS for every action of the route table; the accountant's approve, pay, send and rule changes are refused", { timeout: LOOP_TIMEOUT_MS }, async () => {
      const people = { camille: "member", marc: "finance_lead", alice: "accountant" } as const;
      for (const r of sessionRoutes().filter((x) => x.action !== null)) {
        for (const [who, role] of Object.entries(people)) {
          const a = await probe(appOf(mode), r, IDS.aurore, who);
          const allowed = RIGHTS[role][r.action!];
          if (allowed) expect.soft(passedCore(a), `${r.operationId} as ${role}: ${a.status} ${a.text}`).toBe(true);
          else expect.soft(roleRefused(a), `${r.operationId} as ${role}: ${a.status} ${a.text}`).toBe(true);
        }
      }
      for (const op of ["approveBill", "createPaymentOrder", "sendRequest", "draftRequest", "updateRules"]) {
        const a = await probe(appOf(mode), route(op), IDS.aurore, "alice");
        expect(roleRefused(a), `${op}: ${a.status} ${a.text}`).toBe(true);
      }
    });

    it("CORE-006 lone mode is computed at each call from the people: one active approver holds every right", { timeout: LOOP_TIMEOUT_MS }, async () => {
      const mia = await probe(appOf(mode), route("updateRules"), IDS.atelier, "mia");
      expect(passedCore(mia), `Mia, member, the only active approver: change rules ${mia.status} ${mia.text}`).toBe(true);
      const ann = await probe(appOf(mode), route("approveBill"), IDS.atelier, "ann");
      expect(roleRefused(ann), `the accountant never gains a right in lone mode: ${ann.status} ${ann.text}`).toBe(true);
      // Ivo was invited and never signed in: he does not count. Opening his session makes him active, and counted.
      await resetData();
      await sessionOf("ivo");
      expect((await sql(`SELECT status FROM person WHERE id = 'per_ivo0000001'`))[0]?.status).toBe("active");
      const i = inputOf(route("updateRules"), IDS.atelier);
      const again = await call(appOf(mode), "PUT", i.url, await sessionOf("mia"), i.body);
      expect(roleRefused(again), `a second approver: Mia is a member again: ${again.status} ${again.text}`).toBe(true);
      await resetData();
      expect(await openSessionFor(db, makeClock(env), { email: "rex@tramp-core.example", name: "Rex" }), "a removed person opens no session").toBeNull();
    });

    it("CORE-007 a session ends: removed person, expiry, sign-out; the signed form of a token is the same session", { timeout: LOOP_TIMEOUT_MS }, async () => {
      const me = async (prepare: () => Promise<string>) => {
        await resetData();
        const token = await prepare();
        return call(appOf(mode), "GET", "/v1/me", token);
      };
      expect(passedCore(await me(async () => `${await sessionOf("marc")}.c2lnbmF0dXJl`)), "token.signature").toBe(true);
      const expired = await me(async () => {
        const t = await sessionOf("marc");
        await sql(`UPDATE "session" SET "expiresAt" = '2026-11-16T00:00:00+01:00' WHERE token = $1`, [t]);
        return t;
      });
      expect(expired.code, "expired").toBe("signed_out");
      expect(passedCore(await me(() => session("MARC@tramp-core.example"))), "email case ignored").toBe(true);
      const signedOut = await me(async () => {
        const t = await sessionOf("marc");
        expect(await endSession(db, t)).toBe(true);
        return t;
      });
      expect(signedOut.code, "after sign-out").toBe("signed_out");
      const removed = await me(async () => {
        const t = await sessionOf("sofia");
        await sql(`UPDATE person SET status = 'removed' WHERE id = 'per_sofia00001'`);
        return t;
      });
      expect(removed.code, "a removed person's open session").toBe("signed_out");
    });
  });

  it("CORE-008 every successful write appends ONE event-log row naming person, action, record; reads and refusals none", async () => {
    const scratch = mkdtempSync(join(SERVER, ".server-core-scratch-"));
    writeFileSync(join(scratch, "devices.ts"), `export default (r) => r.serve("PUT /v1/devices", async (q) => ({ registered: true, deviceId: q.body.deviceId }));\n`);
    writeFileSync(
      join(scratch, "settings.ts"),
      `const rules = (q) => ({ entityId: q.params.entityId, approvalThreshold: { cents: 50000, currency: "EUR" }, remindEveryDays: 5, handOverAfterDays: 14, loneMode: false, sheetLanguage: "fr" });
export default (r) => { r.serve("GET /v1/entities/{entityId}/rules", async (q) => rules(q)); r.serve("PUT /v1/entities/{entityId}/rules", async (q) => rules(q)); };\n`,
    );
    writeFileSync(join(scratch, "organisation.ts"), `export default (r) => r.serve("POST /v1/organisation/entities", async () => ({ entity: { id: "ent_newone0001", name: "Neuf" }, groupShown: true }));\n`);
    writeFileSync(join(scratch, "bills.ts"), `export default (r) => r.serve("POST /v1/bills/{billId}/approve", async () => { throw new Error("use case failed"); });\n`);
    const built = await buildApp({ env, ports: buildPorts(env), routesDir: scratch });
    try {
      // these handlers change nothing but the event log, so one reset and one session per person serve the whole test
      await resetData();
      const tokens = { bob: await sessionOf("bob"), alice: await sessionOf("alice"), marc: await sessionOf("marc") };
      const run = async (method: string, url: string, who: keyof typeof tokens, body?: unknown) => (await call(built.app, method, url, tokens[who], body)).status;
      const rows = () => sql(`SELECT organisation_id, person_id, action, record_id, to_char(at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS day FROM event_log ORDER BY action`);
      expect(await rows(), "the reset leaves no event row").toEqual([]);
      expect(await run("PUT", "/v1/devices", "bob", { deviceId: "phone-1", pushToken: "a".repeat(64), platform: "ios", environment: "sandbox" })).toBe(200);
      expect(await run("PUT", `/v1/entities/${IDS.bureau.entityId}/rules`, "bob", { remindEveryDays: 3 })).toBe(200);
      expect(await run("POST", "/v1/organisation/entities", "bob", { name: "Neuf", mailbox: null })).toBe(201);
      expect(await run("GET", `/v1/entities/${IDS.bureau.entityId}/rules`, "bob"), "a read").toBe(200);
      expect(await run("PUT", `/v1/entities/${IDS.aurore.entityId}/rules`, "bob", { remindEveryDays: 3 }), "out of scope").toBe(404);
      expect(await run("PUT", `/v1/entities/${IDS.aurore.entityId}/rules`, "alice", { remindEveryDays: 3 }), "no right").toBe(403);
      expect(await run("POST", `/v1/bills/${IDS.aurore.billId}/approve`, "marc", { warningsShown: [] }), "the use case fails").toBe(500);
      // the clock writes whole seconds: rows of one second have no order of their own, so they are sorted by action
      expect(await rows()).toEqual([
        { organisation_id: "org_bureau0001", person_id: "per_bob0000001", action: "addEntity", record_id: "ent_newone0001", day: "2026-11-17" },
        { organisation_id: "org_bureau0001", person_id: "per_bob0000001", action: "registerDevice", record_id: "per_bob0000001", day: "2026-11-17" },
        { organisation_id: "org_bureau0001", person_id: "per_bob0000001", action: "updateRules", record_id: IDS.bureau.entityId, day: "2026-11-17" },
      ]);
      await expect(sql(`DELETE FROM event_log`), "append-only").rejects.toThrow(/append-only/);
    } finally {
      await built.app.close();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it("CORE-009 the platform link of each mailbox and bank account comes from its own connection row", async () => {
    await resetData();
    const dir = connectionDirectoryOf(db);
    expect(await dir.bankAccount("BE71096123456760")).toEqual({ provider: "kbc", credentialId: "cred-aurore-bank", sharedMailboxUserId: null });
    expect(await dir.mailbox("AURORE@tramp-core.example")).toEqual({ provider: "outlook", credentialId: "cred-aurore-mail", sharedMailboxUserId: null });
    expect(await dir.mailbox("lumen@tramp-core.example"), "a link with no credential of its own: none, never another one").toBeNull();
  });
});

describe("server-core tables are total over the route table", () => {
  it("CORE-010 every write route names its event-log record; every id a route takes has a scope rule", () => {
    const writes = ROUTES.filter((r) => r.method !== "GET").map((r) => r.operationId).sort();
    expect(Object.keys(WRITE_RECORDS).sort()).toEqual(writes);
    const keys = new Set(ROUTES.flatMap((r) => idKeysOfRoute(r)));
    expect([...keys].filter((k) => !(k in INPUT_ID_RULES)), "id keys without a scope rule").toEqual([]);
  });

  it("CORE-011 the service boots with no database: health answers, a call with no session is 401, a token is 500", async () => {
    const bare = readEnv({ TRAMP_TODAY: "2026-11-17" });
    const built = await buildApp({ env: bare, ports: buildPorts(bare) });
    try {
      expect((await built.app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
      expect((await built.app.inject({ method: "GET", url: "/v1/me" })).statusCode).toBe(401);
      const withToken = await built.app.inject({ method: "GET", url: "/v1/me", headers: { authorization: `Bearer ${"t".repeat(32)}` } });
      expect(`${withToken.statusCode} ${withToken.body}`).toContain("500");
      expect(withToken.body).toContain("TRAMP_DATABASE_URL");
    } finally {
      await built.app.close();
    }
  });
});
