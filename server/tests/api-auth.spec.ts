/**
 * api-auth (docs/lanes/api-auth.brief.md "Done when"; contract 0.2.3): sign-in by an emailed code, proven on the
 * REAL service (buildApp, the real route files and server-core) over a throwaway Postgres this file starts and
 * stops, migrated with the real 0001 and 0002 files. Codes are read from the SINK sender (nothing is ever sent).
 * The service clock is a real clock that a test can move forward (lock and expiry minutes).
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AuthApi, Me, RIGHTS } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDatabase } from "../src/core/index.js";
import { sendSignInCode } from "../src/usecases/request-code.js";
import type { CoreDatabase } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { brusselsDateTime } from "../src/ports/clock.js";
import { ApiFailure } from "../src/ports/http.js";
import { readEnv } from "../src/ports/env.js";
import type { Ports, ServerEnv } from "../src/ports/index.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const D = "@tramp-auth.example";
const SEED_SQL = `
INSERT INTO organisation (id, name, has_subsidiaries, entity_word_singular, entity_word_plural, created_at) VALUES
  ('org_authgroup1', 'Groupe Auth', true, 'Centre', 'Centres', now()), ('org_authsolo01', 'Atelier Auth', false, 'Company', 'Companies', now());
INSERT INTO entity (id, organisation_id, name, created_at) VALUES
  ('ent_authaurore', 'org_authgroup1', 'Centre Aurore', '2026-01-01'), ('ent_authlumen1', 'org_authgroup1', 'Centre Lumen', '2026-01-02'),
  ('ent_authsolo01', 'org_authsolo01', 'Atelier Auth', '2026-01-01');
INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
  ('per_authcamille', 'org_authgroup1', 'Camille Lefèvre', 'camille${D}', 'active', 'member', false, '2026-11-01T09:00:00+01:00'),
  ('per_authmarc001', 'org_authgroup1', 'Marc Dumont', 'marc${D}', 'active', 'finance_lead', true, '2026-11-01T09:00:00+01:00'),
  ('per_authivo0001', 'org_authgroup1', 'Ivo Invité', 'ivo${D}', 'invited', 'member', true, '2026-11-01T09:00:00+01:00'),
  ('per_authrex0001', 'org_authgroup1', 'Rex Parti', 'rex${D}', 'removed', 'member', true, '2026-11-01T09:00:00+01:00'),
  ('per_authines001', 'org_authsolo01', 'Inès Martin', 'ines${D}', 'active', 'finance_lead', true, '2026-11-01T09:00:00+01:00'),
  ('per_authnina001', 'org_authgroup1', 'Nina Invitée', 'nina${D}', 'invited', 'member', true, '2026-11-01T09:00:00+01:00');
INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ('per_authcamille', 'ent_authaurore', 'org_authgroup1');`;

let pg: LocalPostgres;
let env: ServerEnv;
let db: CoreDatabase;
let app: FastifyInstance;
let ports: Ports;
let offsetMs = 0;
let senderDown = false;
const later = (minutes: number) => {
  offsetMs += minutes * 60_000;
};

async function call(method: string, url: string, body?: unknown, token?: string) {
  const res = await app.inject({ method: method as "GET", url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(body === undefined ? {} : { payload: body as object }) });
  const json = (res.body ? JSON.parse(res.body) : null) as { error?: { code?: string; retryAfterSeconds?: number } } | null;
  return { status: res.statusCode, text: res.body, json, code: json?.error?.code ?? null, retry: json?.error?.retryAfterSeconds ?? null };
}
const askCode = (email: string, purpose: "sign_in" | "sign_up" = "sign_in") => call("POST", "/v1/auth/code", { email, purpose });
const open = (email: string, code: string) => call("POST", "/v1/auth/session", { email, code });
const mails = async (email: string) => (await ports.sender.sent()).filter((m) => m.to === email.trim().toLowerCase());
const lastCode = async (email: string): Promise<string> => {
  const m = (await mails(email)).at(-1);
  if (!m) throw new Error(`no code in the sink for ${email}`);
  return m.code;
};
const wrongOf = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");
const rows = async (text: string, values: unknown[] = []) => (await db.pool.query(text, values)).rows as Array<Record<string, unknown>>;

describe.skipIf(!postgresAvailable())("api-auth on a throwaway Postgres", () => {
  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("auth");
    pg.migrate("auth"); // every migration: version 2 areas answer some version 1 calls
    env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url("auth"), TRAMP_DATABASE_SSL: "off", TRAMP_SENDER_LIVE: "no" });
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    await db.pool.query(SEED_SQL);
    const real = buildPorts(env);
    ports = {
      ...real,
      clock: { today: () => "2026-11-17", now: () => brusselsDateTime(new Date(Date.parse("2026-11-17T09:00:00+01:00") + offsetMs)) },
      sender: {
        ...real.sender,
        sendCode: async (input) => {
          if (senderDown) throw new ApiFailure("upstream_down", "test: the sender refused (550 mailbox unavailable)");
          await real.sender.sendCode(input);
        },
      },
    };
    ({ app } = await buildApp({ env, ports }));
  }, 120_000);
  afterAll(async () => {
    await app?.close();
    await db?.close();
    pg?.stop();
  });

  it("AUTH-001 a code request for an invited email puts ONE 6-digit code in the sink and answers 202 {sent:true}", async () => {
    const a = await askCode(`ivo${D}`);
    expect(`${a.status} ${a.text}`).toBe('202 {"sent":true}');
    const sent = await mails(`ivo${D}`);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.code).toMatch(/^\d{6}$/);
    expect(sent[0]?.purpose).toBe("sign_in");
  });

  it("AUTH-002 the right code opens a session: the invited person becomes active, the token reads the same Me, the code is used up", async () => {
    const code = await lastCode(`ivo${D}`);
    const a = await open(`ivo${D}`, code);
    expect(a.status, a.text).toBe(200);
    const s = AuthApi.SessionResponse.parse(a.json);
    expect(s.me.person.id).toBe("per_authivo0001");
    expect((await rows(`SELECT status FROM person WHERE id = 'per_authivo0001'`))[0]?.status).toBe("active");
    const me = await call("GET", "/v1/me", undefined, s.token);
    expect(me.status).toBe(200);
    expect(Me.parse(me.json)).toEqual(s.me);
    const again = await open(`ivo${D}`, code);
    expect(`${again.status} ${again.code}`, "a used code").toBe("400 invalid");
    expect(await rows(`SELECT 1 FROM event_log WHERE action = 'openSession' AND record_id = 'per_authivo0001'`)).toHaveLength(1);
  });

  it("AUTH-003 an uninvited email gets the same answer and a code; the right code answers needs_organisation and is NOT used up", async () => {
    const known = await askCode(`camille${D}`);
    const unknown = await askCode(`nobody${D}`, "sign_up");
    expect(`${unknown.status} ${unknown.text}`).toBe(`${known.status} ${known.text}`);
    const code = await lastCode(`nobody${D}`);
    for (const attempt of [1, 2]) {
      const a = await open(`nobody${D}`, code);
      expect(`${a.status} ${a.code}`, `attempt ${attempt}`).toBe("409 needs_organisation");
    }
    expect(await rows(`SELECT 1 FROM "user" WHERE email = $1`, [`nobody${D}`]), "no sign-in user for an email with no organisation").toHaveLength(0);
    expect(await rows(`SELECT wrong_codes FROM sign_in_lockout WHERE email = $1 AND wrong_codes > 0`, [`nobody${D}`]), "a right code is never counted as wrong").toHaveLength(0);
    expect(await rows(`SELECT 1 FROM event_log WHERE action = 'requestCode'`), "a code request writes no event row").toHaveLength(0);
  });

  it("AUTH-004 five wrong codes lock the address for 15 minutes (not_allowed + retryAfterSeconds), even for the right code; then it opens again", async () => {
    await askCode(`marc${D}`);
    const code = await lastCode(`marc${D}`);
    for (let i = 1; i <= 4; i++) expect(`${i} ${(await open(`marc${D}`, wrongOf(code))).code}`).toBe(`${i} invalid`);
    const fifth = await open(`marc${D}`, wrongOf(code));
    expect(`${fifth.status} ${fifth.code} ${fifth.retry}`, "the 5th wrong code locks").toBe("403 not_allowed 900");
    later(5);
    const right = await open(`marc${D}`, code);
    expect(`${right.status} ${right.code} ${right.retry}`, "the right code during the lock").toBe("403 not_allowed 600");
    const before = (await mails(`marc${D}`)).length;
    expect((await askCode(`marc${D}`)).code, "a code request during the lock").toBe("not_allowed");
    expect((await mails(`marc${D}`)).length, "no mail during the lock").toBe(before);
    later(10);
    expect((await open(`marc${D}`, code)).code, "the lock dropped the old code").toBe("invalid");
    later(1);
    expect((await askCode(`marc${D}`)).status).toBe(202);
    expect((await open(`marc${D}`, await lastCode(`marc${D}`))).status, "after the lock a new code opens").toBe(200);
  });

  it("AUTH-005 an unknown address is locked exactly like a known one (no account listing through the lock)", async () => {
    const seq = async (email: string) => {
      await askCode(email);
      const code = await lastCode(email);
      const out: string[] = [];
      for (let i = 0; i < 6; i++) out.push((await open(email, wrongOf(code))).text.replace(/"retryAfterSeconds":\d+/, '"retryAfterSeconds":N'));
      out.push((await askCode(email)).text.replace(/"retryAfterSeconds":\d+/, '"retryAfterSeconds":N'));
      return out;
    };
    const known = await seq(`ines${D}`);
    expect(await seq(`stranger${D}`)).toEqual(known);
    expect(known[4]).toContain('"code":"not_allowed"');
    later(16);
  });

  it("AUTH-006 within 60 s an unused code is not sent again (same answer); after 60 s a new code replaces it", async () => {
    await askCode(`camille${D}`);
    const first = await lastCode(`camille${D}`);
    const n = (await mails(`camille${D}`)).length;
    expect((await askCode(`camille${D}`)).text).toBe('{"sent":true}');
    expect((await mails(`camille${D}`)).length, "no second mail within 60 s").toBe(n);
    later(1.1);
    await askCode(`camille${D}`);
    const second = await lastCode(`camille${D}`);
    expect((await mails(`camille${D}`)).length).toBe(n + 1);
    if (second !== first) expect((await open(`camille${D}`, first)).code, "the replaced code").toBe("invalid");
    expect((await open(`camille${D}`, second)).status).toBe(200);
  });

  it("AUTH-007 a code older than 10 minutes is refused as invalid", async () => {
    later(2);
    await askCode(`ines${D}`);
    const code = await lastCode(`ines${D}`);
    later(10.1);
    expect((await open(`ines${D}`, code)).code).toBe("invalid");
  });

  it("AUTH-008 a removed person with the right code is refused; the case of the address is ignored", async () => {
    await askCode(`REX${D.toUpperCase()}`);
    const r = await open(`rex${D}`, await lastCode(`rex${D}`));
    expect(`${r.status} ${r.code}`).toBe("403 not_allowed");
    later(2);
    await askCode(`Camille${D}`);
    expect((await open(`CAMILLE${D}`, await lastCode(`camille${D}`))).status).toBe(200);
  });

  it("AUTH-009 Me is the person's own: a member's scope and rights, the group shown; the lone finance lead holds every right", async () => {
    later(2);
    await askCode(`camille${D}`);
    const camille = AuthApi.SessionResponse.parse((await open(`camille${D}`, await lastCode(`camille${D}`))).json).me;
    expect(camille.entitiesInScope).toEqual([{ id: "ent_authaurore", name: "Centre Aurore" }]);
    expect({ lone: camille.loneMode, shown: camille.groupShown, count: camille.entityCount, word: camille.organisation.entityWord.plural, ini: camille.person.initials }).toEqual({
      lone: false, shown: true, count: 2, word: "Centres", ini: "CL",
    });
    expect(camille.rights).toEqual(RIGHTS.member);
    await askCode(`ines${D}`);
    const ines = AuthApi.SessionResponse.parse((await open(`ines${D}`, await lastCode(`ines${D}`))).json).me;
    expect({ lone: ines.loneMode, shown: ines.groupShown, all: Object.values(ines.rights).every(Boolean) }).toEqual({ lone: true, shown: false, all: true });
  });

  it("AUTH-010 sign-out ends THIS session only", async () => {
    later(2);
    const token = async () => {
      later(1.1);
      await askCode(`marc${D}`);
      return AuthApi.SessionResponse.parse((await open(`marc${D}`, await lastCode(`marc${D}`))).json).token;
    };
    const [a, b] = [await token(), await token()];
    expect((await call("DELETE", "/v1/auth/session", undefined, a)).text).toBe('{"signedOut":true}');
    expect((await call("GET", "/v1/me", undefined, a)).code).toBe("signed_out");
    expect((await call("GET", "/v1/me", undefined, b)).status).toBe(200);
  });

  it("AUTH-011 one code sent twice at once opens ONE session; the other call is invalid", async () => {
    later(2);
    await askCode(`ines${D}`);
    const code = await lastCode(`ines${D}`);
    expect((await open(`ines${D}`, wrongOf(code))).code, "one wrong code first: the address's lock row exists, as on a busy address").toBe("invalid");
    const before = Number((await rows(`SELECT count(*) AS n FROM "session"`))[0]?.n);
    const both = await Promise.all([open(`ines${D}`, code), open(`ines${D}`, code)]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 400]);
    expect(Number((await rows(`SELECT count(*) AS n FROM "session"`))[0]?.n)).toBe(before + 1);
  });

  it("AUTH-012 a sender failure answers upstream_down and keeps no code, so an immediate retry sends one", async () => {
    later(2);
    senderDown = true;
    const a = await askCode(`camille${D}`);
    senderDown = false;
    expect(`${a.status} ${a.code}`).toBe("502 upstream_down");
    const n = (await mails(`camille${D}`)).length;
    expect((await askCode(`camille${D}`)).status).toBe(202);
    expect((await mails(`camille${D}`)).length, "the retry is not held by the 60 s wait").toBe(n + 1);
  });

  it("AUTH-013 the code is never stored as such: the stored value is a hash", async () => {
    later(2);
    await askCode(`marc${D}`);
    const code = await lastCode(`marc${D}`);
    const stored = await rows(`SELECT value FROM verification WHERE identifier LIKE $1`, [`%marc${D}`]);
    expect(stored).toHaveLength(1);
    expect(String(stored[0]?.value)).toMatch(/^[0-9a-f]{64}$/);
    expect(String(stored[0]?.value)).not.toContain(code);
  });

  it("AUTH-014 an invite code (api-settings' call) is a sign-in code: one invite mail, a sign-in request within 60 s sends none, the invite code opens the session", async () => {
    later(2);
    expect(await sendSignInCode(db, ports, { email: `nina${D}`, purpose: "invite", organisationName: "Groupe Auth" })).toBe("sent");
    const sent = await mails(`nina${D}`);
    expect(sent.map((m) => m.purpose)).toEqual(["invite"]);
    expect((await askCode(`nina${D}`)).text).toBe('{"sent":true}');
    expect(await mails(`nina${D}`), "held: the invite code is still the live one").toHaveLength(1);
    const a = await open(`nina${D}`, sent[0]!.code);
    expect(a.status, a.text).toBe(200);
    expect(AuthApi.SessionResponse.parse(a.json).me.person.id).toBe("per_authnina001");
  });
});
