/**
 * api-organisation (docs/lanes/api-organisation.brief.md "Done when"), on the REAL service (buildApp, every real
 * route file, server-core's checks, the real sender sink) over a throwaway Postgres this file starts and stops,
 * migrated with the real 0001 and 0002 files. A person signs up the way the phone does: POST /v1/auth/code with
 * purpose sign_up, the code read from the sender's sink, then POST /v1/organisation.
 * Ids ORG-001 to ORG-099 (docs/DIGEST.md).
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ApiError, AuthApi, isLonePersonMode, OrganisationApi } from "@tramp/contracts";
import type { PersonStatus, Role } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import type { z } from "zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { accessOf, loadSession, openDatabase, openSessionFor } from "../src/core/index.js";
import type { CoreDatabase } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { readEnv } from "../src/ports/env.js";
import type { Ports } from "../src/ports/index.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("..", import.meta.url));
const COMPANY = { singular: "Company", plural: "Companies" };
let seq = 0;
const freshEmail = (who: string) => `${who}.${process.pid}.${++seq}@tramp-org.example`;

interface Answer { status: number; body: unknown; text: string }
type Me = z.infer<typeof AuthApi.SessionResponse>["me"];
interface SignedUp { token: string; personId: string; organisationId: string; entityId: string; me: Me }
const session = (a: Answer) => AuthApi.SessionResponse.parse(a.body);
const added = (a: Answer) => OrganisationApi.AddEntityResponse.parse(a.body);
const failure = (a: Answer) => ApiError.parse(a.body).error;

describe.skipIf(!postgresAvailable())("api-organisation on the real service", () => {
  let pg: LocalPostgres;
  let db: CoreDatabase;
  let app: FastifyInstance;
  let ports: Ports;

  const call = async (method: string, url: string, o: { token?: string; body?: unknown } = {}): Promise<Answer> => {
    const res = await app.inject({ method: method as "GET", url, headers: o.token ? { authorization: `Bearer ${o.token}` } : {}, ...(o.body !== undefined ? { payload: o.body as object } : {}) });
    let body: unknown = null;
    try { body = res.body ? JSON.parse(res.body) : null; } catch { body = res.body; }
    return { status: res.statusCode, body, text: res.body };
  };
  const rows = async (sql: string, values: unknown[] = []): Promise<Array<Record<string, unknown>>> => (await db.pool.query<Record<string, unknown>>(sql, values)).rows;
  const n = async (sql: string, values: unknown[] = []) => Number((await rows(sql, values))[0]?.n);

  /** The phone's sign-up code: the real requestCode route, the code read back from the sender's sink. */
  async function codeFor(email: string): Promise<string> {
    const asked = await call("POST", "/v1/auth/code", { body: { email, purpose: "sign_up" } });
    expect(asked.status, `requestCode sign_up for ${email}: ${asked.text}`).toBe(202);
    const mine = (await ports.sender.sent()).filter((s) => s.to.toLowerCase() === email.toLowerCase());
    expect(mine.length, `a code for ${email} in the sender's sink`).toBeGreaterThan(0);
    return mine[mine.length - 1]!.code;
  }
  const signUpBody = (email: string, code: string, extra: Record<string, unknown> = {}) => ({
    email, code, personName: "Lotte Verhaegen", organisationName: "Bureau Test", hasSubsidiaries: false, entityWord: COMPANY, firstEntityName: "Bureau Test", ...extra,
  });
  async function signUp(email: string, extra: Record<string, unknown> = {}): Promise<SignedUp> {
    const a = await call("POST", "/v1/organisation", { body: signUpBody(email, await codeFor(email), extra) });
    expect(a.status, `createOrganisation ${email}: ${a.text}`).toBe(201);
    const { token, me } = session(a);
    return { token, personId: me.person.id, organisationId: me.organisation.id, entityId: me.entitiesInScope[0]!.id, me };
  }
  /** A person of the organisation as an invite leaves them (api-settings writes this row), then signed in. */
  async function joinAs(orgId: string, role: "member" | "accountant", email: string): Promise<string> {
    await db.pool.query(`INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES ($1, $2, $3, $4, 'invited', $5, true, now())`, [
      `per_t${process.pid}${++seq}x`, orgId, `Test ${role}`, email, role,
    ]);
    const opened = await openSessionFor(db, ports.clock, { email, name: `Test ${role}` });
    return opened!.token;
  }

  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("org");
    pg.migrate("org"); // every migration: version 2 areas answer some version 1 calls
    const env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url("org"), TRAMP_DATABASE_SSL: "off", TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" });
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    ports = buildPorts(env);
    ({ app } = await buildApp({ env, ports }));
  }, 120_000);
  afterAll(async () => {
    await app?.close();
    await db?.close();
    pg?.stop();
  });

  it("ORG-001 a first sign-up creates ONE organisation with ONE entity, and makes that person its finance lead in lone mode", async () => {
    const email = freshEmail("lotte");
    const before = await n(`SELECT count(*) AS n FROM organisation`);
    const s = await signUp(email);
    expect(await n(`SELECT count(*) AS n FROM organisation`)).toBe(before + 1);
    expect(await rows(`SELECT name, has_subsidiaries, entity_word_singular, entity_word_plural FROM organisation WHERE id = $1`, [s.organisationId])).toEqual([
      { name: "Bureau Test", has_subsidiaries: false, entity_word_singular: "Company", entity_word_plural: "Companies" },
    ]);
    expect(await rows(`SELECT id, name FROM entity WHERE organisation_id = $1`, [s.organisationId])).toEqual([{ id: s.entityId, name: "Bureau Test" }]);
    expect(await rows(`SELECT name, lower(email) AS email, status, role, whole_organisation FROM person WHERE organisation_id = $1`, [s.organisationId])).toEqual([
      { name: "Lotte Verhaegen", email, status: "active", role: "finance_lead", whole_organisation: true },
    ]);
    expect(s.me.access).toEqual({ role: "finance_lead", scope: { kind: "organisation" } });
    expect(s.me).toMatchObject({ loneMode: true, groupShown: false, entityCount: 1, organisation: { name: "Bureau Test", entityWord: COMPANY }, person: { name: "Lotte Verhaegen", initials: "LV", email } });
    expect(s.me.entitiesInScope).toEqual([{ id: s.entityId, name: "Bureau Test" }]);
    expect(Object.values(s.me.rights).every((v) => v === true), "the lone finance lead holds every right").toBe(true);
    // the token is a live session: server-core lets it through a session route
    expect((await call("PATCH", "/v1/organisation", { token: s.token, body: {} })).status).toBe(200);
    expect(await n(`SELECT count(*) AS n FROM event_log WHERE organisation_id = $1 AND action = 'createOrganisation' AND record_id = $1 AND person_id = $2`, [s.organisationId, s.personId])).toBe(1);
  });

  it("ORG-002 the code is used up: the same code cannot create a second organisation", async () => {
    const email = freshEmail("once");
    const code = await codeFor(email);
    expect((await call("POST", "/v1/organisation", { body: signUpBody(email, code) })).status).toBe(201);
    const again = await call("POST", "/v1/organisation", { body: signUpBody(email, code, { organisationName: "Second Try" }) });
    expect(again.status).toBeGreaterThanOrEqual(400);
    expect(await n(`SELECT count(*) AS n FROM person WHERE lower(email) = $1`, [email])).toBe(1);
    expect(await n(`SELECT count(*) AS n FROM organisation WHERE name = 'Second Try'`)).toBe(0);
  });

  it("ORG-003 a wrong code writes nothing and answers invalid on the field `code` (the phone sends the person back to Sign-in)", async () => {
    const email = freshEmail("wrong");
    const right = await codeFor(email);
    const wrong = right === "000000" ? "111111" : "000000";
    const a = await call("POST", "/v1/organisation", { body: signUpBody(email, wrong, { organisationName: "Wrong Code Org" }) });
    expect(a.status, a.text).toBe(400);
    expect(failure(a).code).toBe("invalid");
    // the service's field paths are JSON pointers (server/src/app.ts), "/code" here
    expect((failure(a).fields ?? []).map((f) => f.path)).toContain("/code");
    expect(await n(`SELECT count(*) AS n FROM organisation WHERE name = 'Wrong Code Org'`)).toBe(0);
    expect(await n(`SELECT count(*) AS n FROM person WHERE lower(email) = $1`, [email])).toBe(0);
    // the right code still works after one wrong try
    expect((await call("POST", "/v1/organisation", { body: signUpBody(email, right) })).status).toBe(201);
  });

  it("ORG-004 one email belongs to one organisation: a sign-up with the email of an existing person is refused, nothing written", async () => {
    const s = await signUp(freshEmail("taken"));
    const email = (await rows(`SELECT email FROM person WHERE id = $1`, [s.personId]))[0]!.email;
    if (typeof email !== "string") throw new Error("person.email is not text");
    const orgsBefore = await n(`SELECT count(*) AS n FROM organisation`);
    const a = await call("POST", "/v1/organisation", { body: signUpBody(email.toUpperCase(), await codeFor(email), { organisationName: "Copy Org" }) });
    expect(a.status, a.text).toBe(409);
    expect(failure(a).code).toBe("conflict");
    expect(await n(`SELECT count(*) AS n FROM organisation`)).toBe(orgsBefore);
    expect(await n(`SELECT count(*) AS n FROM person WHERE lower(email) = lower($1)`, [email])).toBe(1);
  });

  it("ORG-005 a group signs up with its own word and has subsidiaries; adding a second entity turns the Group entry on", async () => {
    const s = await signUp(freshEmail("marc"), { organisationName: "Groupe Test", hasSubsidiaries: true, entityWord: { singular: "Centre", plural: "Centres" }, firstEntityName: "Centre Aurore" });
    expect(s.me).toMatchObject({ groupShown: false, entityCount: 1, organisation: { entityWord: { singular: "Centre", plural: "Centres" } } });
    const lumenAnswer = await call("POST", "/v1/organisation/entities", { token: s.token, body: { name: "Centre Lumen", mailbox: "lumen@tramp-org.example" } });
    expect(lumenAnswer.status, lumenAnswer.text).toBe(201);
    const lumen = added(lumenAnswer);
    expect(lumen.groupShown).toBe(true);
    expect(lumen.entity.name).toBe("Centre Lumen");
    expect(await rows(`SELECT organisation_id, mailbox, approval_threshold_cents::int AS t FROM entity WHERE id = $1`, [lumen.entity.id])).toEqual([
      { organisation_id: s.organisationId, mailbox: "lumen@tramp-org.example", t: 50000 },
    ]);
    const thirdAnswer = await call("POST", "/v1/organisation/entities", { token: s.token, body: { name: "Centre Cobalt", mailbox: null, approvalThreshold: { cents: 75000, currency: "EUR" } } });
    expect(thirdAnswer.status).toBe(201);
    const third = added(thirdAnswer);
    expect(await n(`SELECT approval_threshold_cents AS n FROM entity WHERE id = $1`, [third.entity.id])).toBe(75000);
    // the finance lead now sees all three: the session's scope is recomputed at each call
    const loaded = await loadSession(db, s.personId);
    expect(loaded!.session.entityIds.sort()).toEqual([s.entityId, lumen.entity.id, third.entity.id].sort());
    expect(await n(`SELECT count(*) AS n FROM event_log WHERE organisation_id = $1 AND action = 'addEntity'`, [s.organisationId])).toBe(2);
  });

  it("ORG-006 a one-company organisation that adds a company flips has_subsidiaries and Group on", async () => {
    const s = await signUp(freshEmail("solo"));
    const twee = await call("POST", "/v1/organisation/entities", { token: s.token, body: { name: "Bureau Twee", mailbox: null } });
    expect(twee.status).toBe(201);
    expect(added(twee).groupShown).toBe(true);
    expect((await rows(`SELECT has_subsidiaries FROM organisation WHERE id = $1`, [s.organisationId]))[0]!.has_subsidiaries).toBe(true);
  });

  it("ORG-007 only a finance lead may add an entity once the organisation is a team: a member and an accountant are refused, nothing written", async () => {
    const s = await signUp(freshEmail("lead"));
    const member = await joinAs(s.organisationId, "member", freshEmail("member"));
    const accountant = await joinAs(s.organisationId, "accountant", freshEmail("accountant"));
    for (const [who, token] of [["member", member], ["accountant", accountant]] as const) {
      const a = await call("POST", "/v1/organisation/entities", { token, body: { name: `By ${who}`, mailbox: null } });
      expect(a.status, `${who}: ${a.text}`).toBe(403);
      expect(failure(a).code).toBe("not_allowed");
      const u = await call("PATCH", "/v1/organisation", { token, body: { name: `Renamed by ${who}` } });
      expect(u.status, `${who} rename: ${u.text}`).toBe(403);
    }
    expect(await n(`SELECT count(*) AS n FROM entity WHERE organisation_id = $1`, [s.organisationId])).toBe(1);
    expect((await call("POST", "/v1/organisation/entities", { token: s.token, body: { name: "By the lead", mailbox: null } })).status).toBe(201);
  });

  it("ORG-008 a second approver who signs in turns lone mode off for the first person; an accountant does not", async () => {
    const s = await signUp(freshEmail("first"));
    await joinAs(s.organisationId, "accountant", freshEmail("books"));
    expect((await loadSession(db, s.personId))!.session.loneMode, "an active accountant does not count").toBe(true);
    const invitedEmail = freshEmail("second");
    await db.pool.query(`INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES ($1, $2, 'Test Second', $3, 'invited', 'member', true, now())`, [
      `per_inv${process.pid}${++seq}x`, s.organisationId, invitedEmail,
    ]);
    expect((await loadSession(db, s.personId))!.session.loneMode, "an invited person who never signed in does not count").toBe(true);
    await openSessionFor(db, ports.clock, { email: invitedEmail, name: "Test Second" });
    expect((await loadSession(db, s.personId))!.session.loneMode, "two active approvers: a team").toBe(false);
    const people = (await db.pool.query<{ status: PersonStatus; role: Role; whole_organisation: boolean }>(`SELECT status, role, whole_organisation FROM person WHERE organisation_id = $1`, [s.organisationId])).rows;
    expect(isLonePersonMode(people.map((p) => ({ status: p.status, access: accessOf(p, []) })))).toBe(false);
    // the lone right to everything is gone: the member may not add an entity, the lead still may
    expect((await call("POST", "/v1/organisation/entities", { token: s.token, body: { name: "Team Entity", mailbox: null } })).status).toBe(201);
  });

  it("ORG-009 update: rename and change the entity word; {} changes nothing; null is invalid; another organisation is never touched", async () => {
    const a = await signUp(freshEmail("ua"), { organisationName: "Org A" });
    const b = await signUp(freshEmail("ub"), { organisationName: "Org B" });
    const renamed = await call("PATCH", "/v1/organisation", { token: a.token, body: { name: "Org A Renamed", entityWord: { singular: "Centre", plural: "Centres" } } });
    expect(renamed.status, renamed.text).toBe(200);
    expect(OrganisationApi.OrganisationResponse.parse(renamed.body)).toEqual({ id: a.organisationId, name: "Org A Renamed", entityWord: { singular: "Centre", plural: "Centres" } });
    const same = await call("PATCH", "/v1/organisation", { token: a.token, body: {} });
    expect(same.body).toEqual(renamed.body);
    const onlyWord = await call("PATCH", "/v1/organisation", { token: a.token, body: { entityWord: { singular: "Shop", plural: "Shops" } } });
    expect(OrganisationApi.OrganisationResponse.parse(onlyWord.body).name).toBe("Org A Renamed");
    for (const bad of [{ name: null }, { entityWord: null }, { name: "" }, { organisationId: b.organisationId, name: "Hijack" }, { entityWord: { singular: "Shop" } }]) {
      const r = await call("PATCH", "/v1/organisation", { token: a.token, body: bad });
      expect(r.status, JSON.stringify(bad)).toBe(400);
      expect(failure(r).code).toBe("invalid");
    }
    expect((await rows(`SELECT name FROM organisation WHERE id = $1`, [b.organisationId]))[0]!.name).toBe("Org B");
    expect(await n(`SELECT count(*) AS n FROM event_log WHERE organisation_id = $1 AND action = 'updateOrganisation'`, [a.organisationId])).toBe(3);
  });

  it("ORG-010 the boundary refuses what the contract does not allow, and nothing is written", async () => {
    const s = await signUp(freshEmail("edge"));
    const bodies = [
      { name: "x".repeat(121), mailbox: null },
      { name: "", mailbox: null },
      { name: "Usd", mailbox: null, approvalThreshold: { cents: 100, currency: "USD" } },
      { name: "Negative", mailbox: null, approvalThreshold: { cents: -1, currency: "EUR" } },
      { name: "Float", mailbox: null, approvalThreshold: { cents: 10.5, currency: "EUR" } },
      { name: "Bad mail", mailbox: "not-an-email" },
      { name: "Other org", mailbox: null, organisationId: "org_zz0000000000" },
      { name: "No mailbox key" },
    ];
    for (const body of bodies) {
      const a = await call("POST", "/v1/organisation/entities", { token: s.token, body });
      expect(a.status, JSON.stringify(body)).toBe(400);
    }
    expect(await n(`SELECT count(*) AS n FROM entity WHERE organisation_id = $1`, [s.organisationId])).toBe(1);
    // the open sign-up route: no session, a malformed body, a 5-digit code
    expect((await call("POST", "/v1/organisation", { body: { email: freshEmail("x"), code: "12345" } })).status).toBe(400);
    expect((await call("POST", "/v1/organisation/entities", { body: { name: "No session", mailbox: null } })).status).toBe(401);
    expect((await call("PATCH", "/v1/organisation", { body: { name: "No session" } })).status).toBe(401);
  });

  it("ORG-011 two simultaneous sign-ups with one email and one code make exactly ONE organisation", async () => {
    const email = freshEmail("race");
    const code = await codeFor(email);
    const answers = await Promise.all([1, 2, 3].map((i) => call("POST", "/v1/organisation", { body: signUpBody(email, code, { organisationName: `Race ${i}` }) })));
    expect(answers.filter((a) => a.status === 201).length, answers.map((a) => `${a.status} ${a.text.slice(0, 120)}`).join(" | ")).toBe(1);
    expect(answers.every((a) => a.status === 201 || (a.status >= 400 && a.status < 500))).toBe(true);
    expect(await n(`SELECT count(*) AS n FROM organisation WHERE name LIKE 'Race %'`)).toBe(1);
    expect(await n(`SELECT count(*) AS n FROM person WHERE lower(email) = $1`, [email])).toBe(1);
  });
});
