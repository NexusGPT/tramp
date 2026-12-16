/**
 * api-settings (docs/lanes/api-settings.brief.md "Done when"): rules, people and connections, on the REAL service
 * (buildApp, real route files, real server-core) over a throwaway Postgres this file starts and stops, migrated
 * and loaded with the demo seed by the repository's own scripts (`npm run migrate`, `npm run seed`).
 * Each case names what it fails on. Codes come from the sender's SINK (no mail leaves). Bank mode is the fake.
 * One file over the 120-line logic limit on purpose: one battery of cases around one seeded database.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ApiError, SettingsApi } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDatabase, openSessionFor } from "../src/core/index.js";
import type { CoreDatabase } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import type { Ports, ServerEnv } from "../src/ports/index.js";
import { liveState } from "../src/usecases/list-connections.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const example = (name: string): unknown => JSON.parse(readFileSync(join(SERVER, "../contracts/examples", `${name}.json`), "utf8"));
const MISSING_ENT = "ent_zz00000000st";

let pg: LocalPostgres;
let env: ServerEnv;
let ports: Ports;
let db: CoreDatabase;
let app: FastifyInstance;
let filesDir: string;
const tok: Record<string, string> = {};

async function call(method: string, url: string, token: string, body?: unknown) {
  const res = await app.inject({ method: method as "GET", url, headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { payload: body as object }) });
  const json: unknown = JSON.parse(res.body || "null");
  return { status: res.statusCode, text: res.body, json };
}
/** Answers read through the contract's own schemas: a wrong shape fails the parse, never passes as a cast. */
const rules = (a: { json: unknown }) => SettingsApi.Rules.parse(a.json);
const peopleOf = (a: { json: unknown }) => SettingsApi.PeopleResponse.parse(a.json);
const personOf = (a: { json: unknown }) => SettingsApi.PersonResponse.parse(a.json);
const linksOf = (a: { json: unknown }) => SettingsApi.ConnectionsResponse.parse(a.json);
const linkOf = (a: { json: unknown }) => SettingsApi.ConnectionResponse.parse(a.json);
const errorOf = (a: { json: unknown }) => ApiError.parse(a.json).error.code;
const sql = async (text: string, values: unknown[] = []) => (await db.pool.query<Record<string, unknown>>(text, values)).rows;
const signIn = async (email: string) => {
  const s = await openSessionFor(db, makeClock(env), { email, name: "Test" });
  if (s === null) throw new Error(`no session for ${email}`);
  return s.token;
};
const mailsTo = async (to: string) => (await ports.sender.sent()).filter((m) => m.to.toLowerCase() === to.toLowerCase());
function script(name: string): void {
  const r = spawnSync("npm", ["run", "-s", name], { cwd: SERVER, encoding: "utf8", env: { ...process.env, TRAMP_DATABASE_URL: env.TRAMP_DATABASE_URL, TRAMP_DATABASE_SSL: "off", TRAMP_TODAY: "2026-11-17", TRAMP_FILES_DIR: filesDir } });
  if (r.status !== 0) throw new Error(`npm run ${name} failed (${r.status}): ${r.stdout}${r.stderr}`);
}
const invite = (who: string, name: string, email: string, access: unknown) => call("POST", "/v1/people", tok[who]!, { name, email, access, jobTitle: null });

describe.skipIf(!postgresAvailable())("api-settings on the demo seed", () => {
  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("settings");
    filesDir = mkdtempSync(join(tmpdir(), "tramp-set-files-"));
    env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url("settings"), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: filesDir });
    script("migrate");
    script("seed");
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    // a lone MEMBER: the only approver of its organisation, beside an accountant who does not count
    await db.pool.query(`
      INSERT INTO organisation (id, name, has_subsidiaries, created_at) VALUES ('org_lonetest01', 'TEST Lone BV', false, now());
      INSERT INTO entity (id, organisation_id, name, created_at) VALUES ('ent_lonetest01', 'org_lonetest01', 'TEST Lone BV', now());
      INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
        ('per_lonemem01', 'org_lonetest01', 'TEST Lou Member', 'lou@tramp-set.example', 'active', 'member', true, now()),
        ('per_loneacc01', 'org_lonetest01', 'TEST Ada Count', 'ada@tramp-set.example', 'active', 'accountant', true, now());`);
    const people = { camille: "camille@centres-example.test", marc: "marc@centres-example.test", sofia: "sofia@centres-example.test", accountant: "accountant@fiduciaire-example.test", lotte: "lotte@verhaegen-example.test", lou: "lou@tramp-set.example", ada: "ada@tramp-set.example" };
    for (const [who, email] of Object.entries(people)) tok[who] = await signIn(email);
    ports = buildPorts(env);
    ({ app } = await buildApp({ env, ports }));
  }, 240_000);
  afterAll(async () => {
    await app?.close();
    await db?.close();
    pg?.stop();
    if (filesDir) rmSync(filesDir, { recursive: true, force: true });
  });

  it("SET-001 rules read: Aurore's rules are the contract example; Lumen's rules answer Camille exactly like a missing entity", async () => {
    expect(rules(await call("GET", "/v1/entities/ent_aurore01/rules", tok.camille!))).toEqual(example("getRules.aurore"));
    const lumen = await call("GET", "/v1/entities/ent_lumen001/rules", tok.camille!);
    const missing = await call("GET", `/v1/entities/${MISSING_ENT}/rules`, tok.camille!);
    expect([lumen.status, lumen.text]).toEqual([404, missing.text]);
  });

  it("SET-002 only a finance lead changes rules: member and accountant refused, nothing written; Marc's change keeps every absent field", async () => {
    for (const who of ["camille", "accountant"]) expect((await call("PUT", "/v1/entities/ent_aurore01/rules", tok[who]!, { remindEveryDays: 2 })).status, who).toBe(403);
    expect((await sql(`SELECT chase_remind_every_days AS d FROM entity WHERE id = 'ent_aurore01'`))[0]!.d, "refused calls wrote nothing").toBe(5);
    const changed = await call("PUT", "/v1/entities/ent_aurore01/rules", tok.marc!, { remindEveryDays: 3, sheetLanguage: "nl" });
    expect(rules(changed)).toEqual({ ...(example("getRules.aurore") as object), remindEveryDays: 3, sheetLanguage: "nl" });
    expect(rules(await call("GET", "/v1/entities/ent_aurore01/rules", tok.camille!)).remindEveryDays, "saved").toBe(3);
    expect((await sql(`SELECT count(*)::int AS n FROM event_log WHERE action = 'updateRules' AND record_id = 'ent_aurore01'`))[0]!.n).toBe(1);
    expect((await call("PUT", "/v1/entities/ent_aurore01/rules", tok.lotte!, { remindEveryDays: 9 })).status, "a finance lead of another organisation").toBe(404);
  });

  it("SET-003 a raised threshold releases a bill whose step 1 is given; a lowered one releases nothing", async () => {
    await sql(`INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, at) VALUES ('apr_settest001', 'ent_aurore01', 'bill_dt2026118', 'per_camille1', 1, 'approved', now())`);
    const lowered = await call("PUT", "/v1/entities/ent_aurore01/rules", tok.marc!, { approvalThreshold: { cents: 40000, currency: "EUR" } });
    expect(lowered.status).toBe(200);
    expect((await sql(`SELECT stage FROM bill WHERE id = 'bill_dt2026118'`))[0]!.stage, "€1,633.46 still needs step 2 under €400").toBe("to_approve");
    const raised = await call("PUT", "/v1/entities/ent_aurore01/rules", tok.marc!, { approvalThreshold: { cents: 200000, currency: "EUR" } });
    expect(rules(raised).approvalThreshold).toEqual({ cents: 200000, currency: "EUR" });
    expect((await sql(`SELECT stage FROM bill WHERE id = 'bill_dt2026118'`))[0]!.stage, "under €2,000 step 1 is enough").toBe("to_pay");
    expect((await sql(`SELECT stage FROM bill WHERE id = 'bill_team00001'`))[0]!.stage, "another organisation's bill is untouched").toBe("to_approve");
  });

  it("SET-004 the lone approver may change rules and invite even as a member; the accountant may not; a second approver ends it", async () => {
    expect((await call("PUT", "/v1/entities/ent_lonetest01/rules", tok.ada!, { remindEveryDays: 4 })).status, "accountant").toBe(403);
    const lone = await call("PUT", "/v1/entities/ent_lonetest01/rules", tok.lou!, { remindEveryDays: 4 });
    expect([lone.status, rules(lone).loneMode]).toEqual([200, true]);
    const second = await invite("lou", "TEST Sam Second", "sam@tramp-set.example", { role: "member", scope: { kind: "organisation" } });
    expect([second.status, personOf(second).loneMode], "an invited person does not count yet").toEqual([201, true]);
    await signIn("sam@tramp-set.example");
    expect((await call("PUT", "/v1/entities/ent_lonetest01/rules", tok.lou!, { remindEveryDays: 6 })).status, "two approvers: the member loses the right").toBe(403);
    const team = peopleOf(await call("GET", "/v1/people", tok.lou!));
    expect(team.loneMode).toBe(false);
    const sam = team.people.find((p) => p.email === "sam@tramp-set.example");
    expect(sam?.status, "Sam is active once signed in").toBe("active");
    expect((await call("DELETE", `/v1/people/${sam?.id}`, tok.lou!)).status, "a member of a team removes nobody").toBe(403);
  });

  it("SET-005 everyone reads the people list (Camille read-only gets the contract example); another organisation sees none of them", async () => {
    expect(peopleOf(await call("GET", "/v1/people", tok.camille!))).toEqual(example("listPeople.group"));
    const other = peopleOf(await call("GET", "/v1/people", tok.lotte!));
    expect(other.people.map((p) => p.email)).toEqual(["lotte@verhaegen-example.test", "jonas@verhaegen-example.test"]);
  });

  it("SET-006 an invite carries role and scope, puts ONE code mail in the sink; a member or the accountant cannot invite", async () => {
    const email = "nora@tramp-set.example";
    for (const who of ["camille", "accountant"]) expect((await invite(who, "TEST Nora", email, { role: "member", scope: { kind: "organisation" } })).status, who).toBe(403);
    expect(await mailsTo(email), "refused invites sent nothing").toEqual([]);
    const a = await invite("marc", "TEST Nora Smet", email, { role: "member", scope: { kind: "entities", entityIds: ["ent_lumen001", "ent_cobalt01"] } });
    expect(a.status).toBe(201);
    expect(personOf(a).person).toMatchObject({ name: "TEST Nora Smet", initials: "TN", status: "invited", access: { role: "member", scope: { kind: "entities", entityIds: ["ent_cobalt01", "ent_lumen001"] } } });
    const mails = await mailsTo(email);
    expect(mails.map((m) => [m.purpose, /^\d{6}$/.test(m.code)])).toEqual([["invite", true]]);
    expect((await sql(`SELECT role, whole_organisation AS w FROM person WHERE email = $1`, [email]))).toEqual([{ role: "member", w: false }]);
    const lead = await invite("marc", "TEST Finn Lead", "finn@tramp-set.example", { role: "finance_lead", scope: { kind: "organisation" } });
    expect(personOf(lead).person.access).toEqual({ role: "finance_lead", scope: { kind: "organisation" } });
    const [finnMail] = await mailsTo("finn@tramp-set.example");
    const opened = await app.inject({ method: "POST", url: "/v1/auth/session", payload: { email: "finn@tramp-set.example", code: finnMail?.code } });
    expect(opened.statusCode, `the invite code opens a session: ${opened.body.slice(0, 200)}`).toBe(200);
    expect((await sql(`SELECT status FROM person WHERE email = 'finn@tramp-set.example'`))[0]!.status).toBe("active");
    expect((await invite("marc", "x", "x@tramp-set.example", { role: "finance_lead", scope: { kind: "entities", entityIds: ["ent_lumen001"] } })).status, "a finance lead is never scoped").toBe(400);
  });

  it("SET-007 inviting again: an invited email stays one person and its first code stands (a second mail within 60 s is held); an active email is a conflict and gets no mail", async () => {
    const again = await invite("marc", "TEST Nora Smet", "NORA@tramp-set.example", { role: "member", scope: { kind: "organisation" } });
    expect([again.status, personOf(again).person.access.scope]).toEqual([201, { kind: "organisation" }]);
    expect((await mailsTo("nora@tramp-set.example")).length, "held: the first code still works").toBe(1);
    expect((await sql(`SELECT count(*)::int AS n FROM person WHERE lower(email) = 'nora@tramp-set.example'`))[0]!.n).toBe(1);
    const active = await invite("marc", "Camille", "camille@centres-example.test", { role: "member", scope: { kind: "organisation" } });
    expect([active.status, errorOf(active)]).toEqual([409, "conflict"]);
    expect(await mailsTo("camille@centres-example.test")).toEqual([]);
    expect((await invite("marc", "x", "y@tramp-set.example", { role: "member", scope: { kind: "entities", entityIds: ["ent_team00001"] } })).status, "another organisation's entity").toBe(404);
  });

  it("SET-008 removing: only a finance lead, never oneself; the removed person leaves the list and loses the session at once", async () => {
    expect((await call("DELETE", "/v1/people/per_sofia001", tok.camille!)).status).toBe(403);
    expect((await call("DELETE", "/v1/people/per_marc0001", tok.marc!)).status).toBe(403);
    const removed = await call("DELETE", "/v1/people/per_sofia001", tok.marc!);
    expect([removed.status, personOf(removed).person.status, personOf(removed).loneMode]).toEqual([200, "removed", false]);
    expect((await call("DELETE", "/v1/people/per_sofia001", tok.marc!)).status, "a second tap changes nothing").toBe(200);
    expect(peopleOf(await call("GET", "/v1/people", tok.marc!)).people.map((p) => p.id)).not.toContain("per_sofia001");
    expect((await call("GET", "/v1/people", tok.sofia!)).status, "her session ends").toBe(401);
    expect((await call("DELETE", "/v1/people/per_teammem1", tok.marc!)).status, "another organisation's person").toBe(404);
    // the team company: removing its only other approver makes the finance lead lone again (removed people do not count)
    const alone = await call("DELETE", "/v1/people/per_teammem1", tok.lotte!);
    expect([alone.status, personOf(alone).loneMode]).toEqual([200, true]);
    expect(rules(await call("GET", "/v1/entities/ent_team00001/rules", tok.lotte!)).loneMode).toBe(true);
  });

  it("SET-009 connections: Belfius reads ends soon, 5 days of 90 left; Camille sees Aurore's links only", async () => {
    const all = linksOf(await call("GET", "/v1/connections", tok.marc!));
    expect(all).toMatchObject({ sourcesSending: 4, sourcesTotal: 4, toRenew: 1, lastReadAt: "2026-11-17T09:12:00+01:00" });
    expect(all.entities.map((e) => e.entity.id)).toEqual(["ent_lumen001", "ent_aurore01"]);
    const belfius = all.entities[0]?.connections[0];
    expect(belfius).toMatchObject({ id: "con_lumenbank", provider: "belfius", state: "ends_soon", daysLeft: 5, daysTotal: 90, accessEndsOn: "2026-11-22" });
    const ownAnswer = await call("GET", "/v1/connections", tok.camille!);
    const own = linksOf(ownAnswer);
    expect(own.entities.map((e) => e.entity.id)).toEqual(["ent_aurore01"]);
    expect(ownAnswer.text).not.toContain("con_lumen");
    expect(own.dataMode, "no Nexus key in this copy").toBe("photos_and_files_only");
  });

  it("SET-010 a bank consent reads its state from the days left: 15 connected, 14 and 0 ends soon, -1 expired", () => {
    const at = (days_left: number | null, state = "connected" as const) => liveState({ kind: "bank", state, days_left });
    expect([at(15), at(14), at(0), at(-1), at(null), liveState({ kind: "bank", state: "not_connected", days_left: 3 })]).toEqual(["connected", "ends_soon", "ends_soon", "expired", "connected", "not_connected"]);
  });

  it("SET-011 renew: Marc renews Belfius for 90 days from today; Camille cannot; a mailbox has nothing to renew", async () => {
    expect((await call("POST", "/v1/connections/con_lumenbank/renew", tok.camille!)).status, "outside her scope").toBe(404);
    expect((await call("POST", "/v1/connections/con_aurorebank/renew", tok.camille!)).status, "a member manages no link").toBe(403);
    expect((await call("POST", "/v1/connections/con_lumenmail/renew", tok.marc!)).status).toBe(400);
    const renewed = await call("POST", "/v1/connections/con_lumenbank/renew", tok.marc!);
    expect(linkOf(renewed)).toMatchObject({ connection: { id: "con_lumenbank", state: "connected", accessEndsOn: "2027-02-15", daysLeft: 90 }, authorise: null });
    expect(linksOf(await call("GET", "/v1/connections", tok.marc!)).toRenew).toBe(0);
  });

  it("SET-012 start: a link that exists connects again (no second row); a bank the entity has no account at is refused", async () => {
    await sql(`UPDATE connection SET state = 'not_connected' WHERE id = 'con_auroremail'`);
    const again = await call("POST", "/v1/connections", tok.marc!, { entityId: "ent_aurore01", kind: "mailbox", provider: "outlook" });
    expect([again.status, linkOf(again).connection.id, linkOf(again).connection.state]).toEqual([201, "con_auroremail", "connected"]);
    const cobalt = await call("POST", "/v1/connections", tok.marc!, { entityId: "ent_cobalt01", kind: "bank", provider: "kbc" });
    expect(linkOf(cobalt).connection).toMatchObject({ kind: "bank", label: "BE90 •••• 7781", daysLeft: 90 });
    expect((await call("POST", "/v1/connections", tok.marc!, { entityId: "ent_cobalt01", kind: "bank", provider: "ing" })).status).toBe(400);
    expect((await sql(`SELECT count(*)::int AS n FROM connection WHERE entity_id = 'ent_aurore01'`))[0]!.n).toBe(2);
  });

  it("SET-013 outside the fake bank no consent page can be opened yet: renew and start answer not_built and change nothing", async () => {
    const live = await buildApp({ env: { ...env, TRAMP_BANK_MODE: "nexus" }, ports });
    try {
      const before = await sql(`SELECT state, access_ends_on::text AS d FROM connection WHERE id = 'con_aurorebank'`);
      const renew = await live.app.inject({ method: "POST", url: "/v1/connections/con_aurorebank/renew", headers: { authorization: `Bearer ${tok.marc}` } });
      const start = await live.app.inject({ method: "POST", url: "/v1/connections", headers: { authorization: `Bearer ${tok.marc}` }, payload: { entityId: "ent_lumen001", kind: "bank", provider: "belfius" } });
      expect([renew.statusCode, start.statusCode]).toEqual([501, 501]);
      expect(await sql(`SELECT state, access_ends_on::text AS d FROM connection WHERE id = 'con_aurorebank'`)).toEqual(before);
    } finally {
      await live.app.close();
    }
  });
});
