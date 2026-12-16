/**
 * api-devices (docs/lanes/api-devices.brief.md "Done when": a device token registers once per person and phone; a
 * second register replaces it). Proven on the REAL service (buildApp: the real route files, the real server-core,
 * the registrar's contract check) over a throwaway Postgres this file starts and stops itself, migrated with the
 * real 0001 and 0002 files. Every call goes through HTTP with a session opened as sign-in opens it.
 * Ids DEV-001 to DEV-099 (docs/DIGEST.md "Test id allocation").
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { documentMissingNotice } from "../src/adapters/push/index.js";
import { buildApp } from "../src/app.js";
import { openDatabase, openSessionFor } from "../src/core/index.js";
import type { CoreDatabase } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import type { ServerEnv } from "../src/ports/env.js";
import type { Ports } from "../src/ports/index.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

// Two invented organisations. Camille (member of one centre), Marc (finance lead), Alice (accountant) in the group;
// Bob in another organisation, to whom a phone of the group is handed.
const SEED_SQL = `
INSERT INTO organisation (id, name, has_subsidiaries, created_at) VALUES ('org_devgroup01', 'Groupe Dev', true, now()), ('org_devother01', 'Bureau Dev', false, now());
INSERT INTO entity (id, organisation_id, name, mailbox, created_at) VALUES
  ('ent_devaurore1', 'org_devgroup01', 'Centre Aurore', NULL, '2026-01-01'), ('ent_devlumen01', 'org_devgroup01', 'Centre Lumen', NULL, '2026-01-02'),
  ('ent_devbureau1', 'org_devother01', 'Bureau Dev', NULL, '2026-01-01');
INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
  ('per_devcamille', 'org_devgroup01', 'Camille', 'camille@tramp-dev.example', 'active', 'member', false, '2026-11-01T09:00:00+01:00'),
  ('per_devmarc001', 'org_devgroup01', 'Marc', 'marc@tramp-dev.example', 'active', 'finance_lead', true, '2026-11-01T09:00:00+01:00'),
  ('per_devalice01', 'org_devgroup01', 'Alice', 'alice@tramp-dev.example', 'active', 'accountant', true, '2026-11-01T09:00:00+01:00'),
  ('per_devbob0001', 'org_devother01', 'Bob', 'bob@tramp-dev.example', 'active', 'finance_lead', true, '2026-11-01T09:00:00+01:00');
INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ('per_devcamille', 'ent_devaurore1', 'org_devgroup01');`;

const PERSON = { camille: "per_devcamille", marc: "per_devmarc001", alice: "per_devalice01", bob: "per_devbob0001" } as const;
type Who = keyof typeof PERSON;
const TOKEN_A = "a1".repeat(32);
const TOKEN_B = "b2".repeat(32);
const TOKEN_C = "c3".repeat(32);
const body = (deviceId: string, pushToken: string, environment: "sandbox" | "production" = "sandbox") => ({ deviceId, pushToken, platform: "ios", environment });

interface Row {
  person_id: string;
  device_id: string;
  push_token: string;
  platform: string;
  environment: string;
  registered_at: string;
  updated_at: string;
}

const SERVER = fileURLToPath(new URL("../", import.meta.url));
let pg: LocalPostgres;
let env: ServerEnv;
let db: CoreDatabase;
let app: FastifyInstance;
let ports: Ports;
const tokens: Partial<Record<Who, string>> = {};

async function register(who: Who | null, payload: unknown) {
  const token = who === null ? undefined : tokens[who];
  const res = await app.inject({ method: "PUT", url: "/v1/devices", headers: token ? { authorization: `Bearer ${token}` } : {}, payload: payload as object });
  return { status: res.statusCode, text: res.body, code: (JSON.parse(res.body || "{}") as { error?: { code?: string } }).error?.code };
}
const rows = async (): Promise<Row[]> =>
  (
    await db.pool.query(
      `SELECT person_id, device_id, push_token, platform, environment, registered_at::text, updated_at::text FROM device_registration ORDER BY person_id, device_id`,
    )
  ).rows as Row[];
const eventRows = async () =>
  (await db.pool.query(`SELECT id, organisation_id, person_id, action, record_id FROM event_log WHERE action = 'registerDevice'`)).rows as Array<Record<string, string>>;

describe.skipIf(!postgresAvailable())("api-devices on a throwaway Postgres", () => {
  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("devices");
    pg.migrate("devices"); // every migration: version 2 areas answer some version 1 calls
    env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url("devices"), TRAMP_DATABASE_SSL: "off" });
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    await db.pool.query(SEED_SQL);
    for (const who of Object.keys(PERSON) as Who[]) {
      const s = await openSessionFor(db, makeClock(env), { email: `${who}@tramp-dev.example`, name: who });
      if (s === null) throw new Error(`no session for ${who}`);
      tokens[who] = s.token;
    }
    ports = buildPorts(env);
    ({ app } = await buildApp({ env, ports }));
  }, 120_000);
  afterAll(async () => {
    await app?.close();
    await db?.close();
    pg?.stop();
  });
  beforeEach(async () => {
    await db.pool.query("DELETE FROM device_registration");
  });

  it("DEV-001 a first register answers exactly the contract's answer and writes one row for the session's person", async () => {
    const a = await register("camille", body("phone-camille", TOKEN_A, "sandbox"));
    expect(`${a.status} ${a.text}`).toBe(`200 {"registered":true,"deviceId":"phone-camille"}`);
    const [row, ...rest] = await rows();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ person_id: PERSON.camille, device_id: "phone-camille", push_token: TOKEN_A, platform: "ios", environment: "sandbox" });
    expect(row?.registered_at, "a first register: registered and updated at the same instant").toBe(row?.updated_at);
    expect(row?.registered_at.slice(0, 10), "the service clock (TRAMP_TODAY) dates the row").toBe("2026-11-17");
  });

  it("DEV-002 a second register of the same person and phone replaces the token and the environment; still one row", async () => {
    expect((await register("marc", body("phone-marc", TOKEN_A, "sandbox"))).status).toBe(200);
    const [first] = await rows();
    await new Promise((r) => setTimeout(r, 1100));
    const again = await register("marc", body("phone-marc", TOKEN_B, "production"));
    expect(`${again.status} ${again.text}`).toBe(`200 {"registered":true,"deviceId":"phone-marc"}`);
    const after = await rows();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ person_id: PERSON.marc, device_id: "phone-marc", push_token: TOKEN_B, environment: "production" });
    expect(after.some((r) => r.push_token === TOKEN_A), "the old token is gone").toBe(false);
    expect(after[0]?.registered_at, "the phone's first registration date is kept").toBe(first?.registered_at);
    expect(after[0]?.updated_at, "the replacement is dated").not.toBe(first?.updated_at);
    // the same register sent twice (the phone retries) changes nothing
    expect((await register("marc", body("phone-marc", TOKEN_B, "production"))).status).toBe(200);
    expect(await rows()).toHaveLength(1);
  });

  it("DEV-003 one row per phone: one person with two phones keeps both; every role may register", async () => {
    expect((await register("alice", body("phone-alice-1", TOKEN_A))).status, "the accountant").toBe(200);
    expect((await register("alice", body("phone-alice-2", TOKEN_B))).status).toBe(200);
    expect((await register("camille", body("phone-camille", TOKEN_C))).status, "a member").toBe(200);
    expect((await rows()).map((r) => `${r.person_id} ${r.device_id} ${r.push_token}`)).toEqual([
      `${PERSON.alice} phone-alice-1 ${TOKEN_A}`,
      `${PERSON.alice} phone-alice-2 ${TOKEN_B}`,
      `${PERSON.camille} phone-camille ${TOKEN_C}`,
    ]);
  });

  it("DEV-004 a phone handed to someone else moves with its token, even across organisations; the answer says nothing of the first owner", async () => {
    expect((await register("camille", body("phone-shared", TOKEN_A))).status).toBe(200);
    const moved = await register("bob", body("phone-shared", TOKEN_A));
    expect(`${moved.status} ${moved.text}`, "the same answer as a first register").toBe(`200 {"registered":true,"deviceId":"phone-shared"}`);
    expect((await rows()).map((r) => `${r.person_id} ${r.device_id} ${r.push_token}`)).toEqual([`${PERSON.bob} phone-shared ${TOKEN_A}`]);
    // the same person, the token now reported by another install of the app (a new identifierForVendor): one row holds it
    expect((await register("bob", body("phone-shared-reinstalled", TOKEN_A))).status).toBe(200);
    expect((await rows()).map((r) => `${r.person_id} ${r.device_id}`)).toEqual([`${PERSON.bob} phone-shared-reinstalled`]);
  });

  it("DEV-005 the boundary: a body outside the contract answers 400 invalid and writes nothing", async () => {
    const bad: Array<[string, unknown]> = [
      ["person named in the body (strict)", { ...body("phone-x", TOKEN_A), personId: PERSON.marc }],
      ["upper-case token", body("phone-x", TOKEN_A.toUpperCase())],
      ["token too short", body("phone-x", "ab".repeat(15))],
      ["token not hex", body("phone-x", "zz".repeat(32))],
      ["another platform", { ...body("phone-x", TOKEN_A), platform: "android" }],
      ["another environment", { ...body("phone-x", TOKEN_A), environment: "development" }],
      ["empty phone id", body("", TOKEN_A)],
      ["phone id over 100", body("p".repeat(101), TOKEN_A)],
      ["no token", { deviceId: "phone-x", platform: "ios", environment: "sandbox" }],
      ["token as a number", { ...body("phone-x", TOKEN_A), pushToken: 12345 }],
      ["no body", undefined],
    ];
    for (const [why, payload] of bad) {
      const a = await register("camille", payload);
      expect.soft(`${a.status} ${a.code}`, why).toBe("400 invalid");
    }
    expect(await rows()).toEqual([]);
  });

  it("DEV-006 no session or a bad token answers 401 signed_out and writes nothing", async () => {
    expect((await register(null, body("phone-x", TOKEN_A))).code).toBe("signed_out");
    const res = await app.inject({ method: "PUT", url: "/v1/devices", headers: { authorization: `Bearer ${"x".repeat(32)}` }, payload: body("phone-x", TOKEN_A) });
    expect(res.statusCode).toBe(401);
    expect(await rows()).toEqual([]);
  });

  it("DEV-007 each successful register appends one event-log row naming the person; a refused one appends none", async () => {
    const before = new Set((await eventRows()).map((e) => e.id));
    await register("camille", body("phone-camille", TOKEN_A));
    await register("bob", body("phone-bob", TOKEN_B));
    await register("camille", body("phone-camille", "nothex"));
    await register(null, body("phone-camille", TOKEN_A));
    const added = (await eventRows()).filter((e) => !before.has(e.id));
    // two rows in the same second have no order between them: compare as a sorted list
    expect(added.map((e) => `${e.organisation_id} ${e.person_id} ${e.action} ${e.record_id}`).sort()).toEqual([
      `org_devgroup01 ${PERSON.camille} registerDevice ${PERSON.camille}`,
      `org_devother01 ${PERSON.bob} registerDevice ${PERSON.bob}`,
    ]);
  });

  it("DEV-008 concurrent registers: one token sent by two people at once, and one phone sending two tokens at once, leave one row each", async () => {
    const handOver = await Promise.all(
      Array.from({ length: 12 }, (_, i) => register(i % 2 === 0 ? "camille" : "bob", body(i % 2 === 0 ? "phone-c" : "phone-b", TOKEN_A))),
    );
    expect(handOver.map((a) => a.status)).toEqual(Array(12).fill(200));
    expect((await rows()).filter((r) => r.push_token === TOKEN_A), "a push token belongs to ONE person").toHaveLength(1);
    await db.pool.query("DELETE FROM device_registration");
    const twoTokens = await Promise.all(Array.from({ length: 12 }, (_, i) => register("marc", body("phone-marc", i % 2 === 0 ? TOKEN_B : TOKEN_C))));
    expect(twoTokens.map((a) => a.status)).toEqual(Array(12).fill(200));
    expect(await rows(), "one row per person and phone").toHaveLength(1);
  });

  it("DEV-009 a stored token is one the push adapter accepts: the notice built from the table is recorded for that phone", async () => {
    await register("camille", body("phone-camille", TOKEN_A, "production"));
    const stored = (await rows()).map((r) => r.push_token);
    const notice = documentMissingNotice({ deviceTokens: stored, supplier: "Garage Nordique", amount: { cents: 173140, currency: "EUR" }, paidOn: "2026-10-17", movementId: "mv_devmovement1" });
    expect(await ports.push.notify(notice)).toEqual({ delivered: 1 });
    expect((await ports.push.sent()).at(-1)?.deviceTokens).toEqual([TOKEN_A]);
  });
});
