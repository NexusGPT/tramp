/**
 * The supplier portal's sign-in (bill-pay.md 4.13: "Sign-in by email code (version 1 sign-in route, a separate
 * audience)"; BILL-74's first half; docs/CONSTANTS.md C13, C14). High-risk: it opens tramp to people outside the
 * organisation, so every case here proves a refusal next to its positive control.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../../src/app.js";
import { buildPorts } from "../../../src/ports/build.js";
import { readEnv } from "../../../src/ports/env.js";
import {
  CAMILLE,
  codesFor,
  count,
  dbTitle,
  DELVAUX,
  DELVAUX_EMAIL,
  ELEC,
  eventsOf,
  needsDatabase,
  newPortalCode,
  portalSignIn,
  refusal,
  RIG_TIMEOUT_MS,
  sha256,
  startPortalRig,
  TEST_TIMEOUT_MS,
  withEventRefused,
} from "./harness.js";
import type { Rig } from "./harness.js";

const ELEC_EMAIL = "billing@elec-benelux.example";
/** Brasserie Lumen, whose billing email SVC-004 points at Camille (a person of the organisation) for one test. */
const LUMEN = "sup_brasslum1";

describe.skipIf(!needsDatabase())(dbTitle("supplier portal sign-in"), () => {
  let rig: Rig;
  beforeAll(async () => {
    rig = await startPortalRig("bpsignin");
  }, RIG_TIMEOUT_MS);
  afterAll(async () => {
    await rig?.close();
  }, RIG_TIMEOUT_MS);

  it("SVC-BILLS-PORTAL-001 an email the portal does not know gets the same answer and no mail", { timeout: TEST_TIMEOUT_MS }, async () => {
    const stranger = "nobody-bp001@stranger.example";
    const asked = await rig.call("POST", "/v1/portal/auth/code", { body: { email: stranger } });
    expect(asked.status, asked.text).toBe(201);
    expect(asked.body).toEqual({ sent: true });
    expect(await codesFor(rig, stranger), "no code leaves for an unknown address").toEqual([]);
    expect((await newPortalCode(rig, DELVAUX_EMAIL)).length, "control: the known address gets a code").toBe(6);
  });

  it("SVC-BILLS-PORTAL-002 a wrong code is refused; the right code opens a portal session for Delvaux only; only hashes are stored", { timeout: TEST_TIMEOUT_MS }, async () => {
    const right = await codesFor(rig, DELVAUX_EMAIL).then((c) => c[c.length - 1]!);
    const stored = rig.sql(`SELECT value FROM verification WHERE identifier = 'portal-code:${DELVAUX_EMAIL}'`);
    expect(stored.length, "one portal code row for the address").toBe(1);
    const value = stored[0]![0]!;
    expect(value, "a 64-character hex digest").toMatch(/^[0-9a-f]{64}$/);
    expect(value, "never the code itself").not.toContain(right);
    // a database reader who tries the obvious digests of a 6-digit code must not find this one: it is keyed
    for (const guess of [right, `${DELVAUX_EMAIL}:${right}`, `portal:${DELVAUX_EMAIL}:${right}`]) expect(value, `not sha256(${guess.replace(right, "<code>")})`).not.toBe(sha256(guess));
    const wrong = right === "000000" ? "111111" : "000000";
    const refused = await rig.call("POST", "/v1/portal/auth/session", { body: { email: DELVAUX_EMAIL, code: wrong } });
    expect(refusal(refused), refused.text).toBe("400 invalid");
    const opened = await rig.call("POST", "/v1/portal/auth/session", { body: { email: DELVAUX_EMAIL, code: right } });
    expect(opened.status, opened.text.slice(0, 300)).toBe(201);
    const body = opened.body as { token: string; expiresAt: string; suppliers: Array<{ id: string }> };
    expect(body.suppliers.map((s) => s.id), "the session names Delvaux, and only Delvaux").toEqual([DELVAUX]);
    expect(body.expiresAt, "the session says when it ends").toMatch(/^2026-1[12]-\d\dT/);
    expect(count(rig, `SELECT count(*) FROM person WHERE lower(email) = '${DELVAUX_EMAIL}'`), "a portal person is never a person row").toBe(0);
    const person = rig.sql(`SELECT id FROM portal_person WHERE email = '${DELVAUX_EMAIL}'`);
    expect(person.length, "one portal person for Delvaux").toBe(1);
    // the service's clock is the demo day (TRAMP_TODAY 2026-11-17), not this machine's
    const session = rig.sql(`SELECT email, supplier_ids::text, array_length(portal_person_ids, 1), revoked_at IS NULL, expires_at > '2026-11-17T23:59:59+01:00' FROM portal_session WHERE token_sha256 = '${sha256(body.token)}'`);
    expect(session, "the session is one portal_session row, under the token's hash").toEqual([[DELVAUX_EMAIL, `{${DELVAUX}}`, "1", "t", "t"]]);
    expect(count(rig, `SELECT count(*) FROM portal_session WHERE token_sha256 = '${body.token}'`), "the token itself is never stored").toBe(0);
    expect(count(rig, `SELECT count(*) FROM verification WHERE identifier LIKE 'portal-session:%'`), "no session in the sign-in library's table").toBe(0);
    const events = eventsOf(rig, person[0]![0]!).filter((e) => e[0] === "createSession");
    expect(events.length, "the sign-in filed one event row on the portal person").toBe(1);
    expect(events[0]!.slice(0, 3), "its subject is the portal person").toEqual(["createSession", "portal_person", person[0]![0]!]);
    expect(events[0]![5], "no token or code in the event detail").not.toContain(body.token);
    expect(events[0]![5]).not.toContain(right);
  });

  it("SVC-BILLS-PORTAL-008 the fifth wrong code locks the address for 15 minutes, even against the right code", { timeout: TEST_TIMEOUT_MS }, async () => {
    const right = await newPortalCode(rig, ELEC_EMAIL);
    const wrong = right === "000000" ? "111111" : "000000";
    for (let n = 1; n <= 4; n += 1) {
      const a = await rig.call("POST", "/v1/portal/auth/session", { body: { email: ELEC_EMAIL, code: wrong } });
      expect(refusal(a), `wrong code ${n} of 5`).toBe("400 invalid");
    }
    const fifth = await rig.call("POST", "/v1/portal/auth/session", { body: { email: ELEC_EMAIL, code: wrong } });
    expect(refusal(fifth), "the fifth wrong code locks").toBe("403 not_allowed");
    const wait = (fifth.body as { error?: { retryAfterSeconds?: number } }).error?.retryAfterSeconds ?? 0;
    expect(wait > 840 && wait <= 900, `the lock lasts 15 minutes (${wait} s)`).toBe(true);
    const locked = await rig.call("POST", "/v1/portal/auth/session", { body: { email: ELEC_EMAIL, code: right } });
    expect(refusal(locked), "the right code during the lock").toBe("403 not_allowed");
    expect(count(rig, `SELECT count(*) FROM verification WHERE identifier = 'portal-code:${ELEC_EMAIL}'`), "the lock drops the code").toBe(0);
    expect(count(rig, `SELECT count(*) FROM portal_session WHERE email = '${ELEC_EMAIL}'`), "no session opened").toBe(0);
  });

  it("SVC-BILLS-PORTAL-009 the sign-in and its event row are one transaction: no event row, no session", { timeout: TEST_TIMEOUT_MS }, async () => {
    const code = await newPortalCode(rig, DELVAUX_EMAIL);
    const sessionsBefore = count(rig, "SELECT count(*) FROM portal_session");
    const refused = await withEventRefused(rig, "createSession", () => rig.call("POST", "/v1/portal/auth/session", { body: { email: DELVAUX_EMAIL, code } }));
    expect(refused.status, "the sign-in fails when its event row cannot be written").toBe(500);
    expect(count(rig, "SELECT count(*) FROM portal_session"), "no session stays without its event row").toBe(sessionsBefore);
    const opened = await rig.call("POST", "/v1/portal/auth/session", { body: { email: DELVAUX_EMAIL, code } });
    expect(opened.status, "control: the same code then opens a session (the failed try used nothing up)").toBe(201);
  });

  it("SVC-BILLS-PORTAL-006 a revoked or expired portal session answers 401", { timeout: TEST_TIMEOUT_MS }, async () => {
    const revoked = await portalSignIn(rig, DELVAUX_EMAIL);
    const ok = await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`, { token: revoked.token });
    expect(ok.status, "control: the session works before").toBe(200);
    rig.sql(`UPDATE portal_session SET revoked_at = now() WHERE token_sha256 = '${sha256(revoked.token)}'`);
    expect(refusal(await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`, { token: revoked.token })), "a revoked session").toBe("401 signed_out");
    const expired = await portalSignIn(rig, DELVAUX_EMAIL);
    // before the service's clock (the demo day 2026-11-17), whatever this machine's date
    rig.sql(`UPDATE portal_session SET expires_at = '2026-11-01T00:00:00+01:00' WHERE token_sha256 = '${sha256(expired.token)}'`);
    expect(refusal(await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`, { token: expired.token })), "an expired session").toBe("401 signed_out");
  });

  it("SVC-BILLS-PORTAL-007 a supplier added to the portal person after sign-in is not reachable by that session", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = await portalSignIn(rig, DELVAUX_EMAIL);
    rig.sql(`UPDATE portal_person SET supplier_ids = supplier_ids || '{${ELEC}}'::text[] WHERE email = '${DELVAUX_EMAIL}'`);
    try {
      expect(refusal(await rig.call("GET", `/v1/portal/bills?supplierId=${ELEC}`, { token: before.token })), "Elec through the older session").toBe("404 not_found");
      expect((await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`, { token: before.token })).status, "control: Delvaux still answers").toBe(200);
    } finally {
      rig.sql(`UPDATE portal_person SET supplier_ids = array_remove(supplier_ids, '${ELEC}') WHERE email = '${DELVAUX_EMAIL}'`);
    }
  });

  it("SVC-BILLS-PORTAL-003 a portal session opens no organisation route, and a person session opens no portal route", { timeout: TEST_TIMEOUT_MS }, async () => {
    const portal = await portalSignIn(rig, DELVAUX_EMAIL);
    const orgRoute = await rig.call("GET", "/v1/bills", { token: portal.token });
    expect(refusal(orgRoute), "a portal token on GET /v1/bills").toBe("401 signed_out");
    const camille = await rig.signIn(CAMILLE);
    const asPerson = await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`, { token: camille.token });
    expect(refusal(asPerson), "Camille's person token on the portal").toBe("401 signed_out");
    const none = await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`);
    expect(refusal(none), "no token on the portal").toBe("401 signed_out");
    const own = await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`, { token: portal.token });
    expect(own.status, `control: the portal token opens the portal: ${own.text.slice(0, 200)}`).toBe(200);
  });

  it("SVC-BILLS-PORTAL-004 a person's sign-in code does not open the portal, for a person who holds a supplier", { timeout: TEST_TIMEOUT_MS }, async () => {
    // For this test Camille (a person of the organisation) is also Brasserie Lumen's billing address, so the portal
    // knows her: a portal that took version 1 codes would open a session here.
    const lumenEmail = rig.sql(`SELECT email FROM supplier WHERE id = '${LUMEN}'`)[0]![0]!;
    rig.sql(`UPDATE supplier SET email = '${CAMILLE}' WHERE id = '${LUMEN}'`);
    try {
      const before = (await codesFor(rig, CAMILLE)).length;
      const asked = await rig.call("POST", "/v1/auth/code", { body: { email: CAMILLE, purpose: "sign_in" } });
      expect(asked.status, `the version 1 code request: ${asked.text.slice(0, 200)}`).toBe(202);
      const after = await codesFor(rig, CAMILLE);
      expect(after.length, "one new version 1 code for Camille").toBe(before + 1);
      const v1Code = after[after.length - 1]!;
      expect(count(rig, `SELECT count(*) FROM verification WHERE identifier = 'sign-in-code:${CAMILLE}'`), "control: it is a version 1 code").toBe(1);
      const tried = await rig.call("POST", "/v1/portal/auth/session", { body: { email: CAMILLE, code: v1Code } });
      expect(refusal(tried), "Camille's version 1 code at the portal").toBe("400 invalid");
      const portal = await portalSignIn(rig, CAMILLE);
      expect((portal.body.suppliers as Array<{ id: string }>).map((s) => s.id), "control: her portal code opens Lumen's portal").toEqual([LUMEN]);
      const own = await rig.call("POST", "/v1/auth/session", { body: { email: CAMILLE, code: v1Code } });
      expect(own.status, `control: her version 1 code still opens her own sign-in: ${own.text.slice(0, 200)}`).toBe(200);
    } finally {
      rig.sql(`UPDATE supplier SET email = '${lumenEmail}' WHERE id = '${LUMEN}'`);
    }
  });

  it("SVC-BILLS-PORTAL-005 a version 1 code sent to Delvaux's own billing email does not open the portal", { timeout: TEST_TIMEOUT_MS }, async () => {
    // Version 1's requestCode mails any address (no account listing), so a person-sign-in code can reach a supplier's
    // mailbox. It must not open the portal: the two surfaces keep separate codes.
    const before = (await codesFor(rig, DELVAUX_EMAIL)).length;
    const asked = await rig.call("POST", "/v1/auth/code", { body: { email: DELVAUX_EMAIL, purpose: "sign_in" } });
    expect(asked.status, `the version 1 code request: ${asked.text.slice(0, 200)}`).toBe(202);
    const after = await codesFor(rig, DELVAUX_EMAIL);
    expect(after.length, "one new code reached Delvaux's mailbox").toBe(before + 1);
    expect(count(rig, `SELECT count(*) FROM verification WHERE identifier = 'sign-in-code:${DELVAUX_EMAIL}'`), "control: it is a version 1 code").toBe(1);
    const tried = await rig.call("POST", "/v1/portal/auth/session", { body: { email: DELVAUX_EMAIL, code: after[after.length - 1]! } });
    expect(refusal(tried), "Delvaux's version 1 code at the portal").toBe("400 invalid");
    const own = await portalSignIn(rig, DELVAUX_EMAIL);
    expect(own.token.length, "control: the portal's own code opens the portal").toBeGreaterThan(20);
  });

  it("SVC-BILLS-PORTAL-016 without TRAMP_SECRET_KEY the portal sign-in answers not_built: no code, no session, no lockout count", { timeout: TEST_TIMEOUT_MS }, async () => {
    // A second service on the same database, set up as the rig is but with no TRAMP_SECRET_KEY (server/src/ports/env.ts:40:
    // "Absent: those features answer not_built"); the rig itself always has one.
    const env = readEnv({ TZ: "Europe/Brussels", TRAMP_TODAY: "2026-11-17", TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no", TRAMP_DATABASE_URL: rig.dbUrl!, TRAMP_FILES_DIR: join(tmpdir(), "tramp-bp016-files") });
    expect(env.TRAMP_SECRET_KEY, "control: this service has no key").toBeUndefined();
    const ports = buildPorts(env);
    const { app } = await buildApp({ env, ports });
    try {
      const codesBefore = count(rig, "SELECT count(*) FROM verification WHERE identifier LIKE 'portal-code:%'");
      const lockBefore = rig.sql(`SELECT coalesce(max(wrong_codes), 0) FROM sign_in_lockout WHERE email = '${DELVAUX_EMAIL}'`)[0]![0];
      const asked = await app.inject({ method: "POST", url: "/v1/portal/auth/code", payload: { email: DELVAUX_EMAIL } });
      expect(asked.statusCode, asked.body).toBe(501);
      expect(asked.json(), "the answer names the missing setting").toMatchObject({ error: { code: "not_built", message: expect.stringContaining("TRAMP_SECRET_KEY") } });
      const opened = await app.inject({ method: "POST", url: "/v1/portal/auth/session", payload: { email: DELVAUX_EMAIL, code: "123456" } });
      expect(opened.statusCode, opened.body).toBe(501);
      expect(opened.json()).toMatchObject({ error: { code: "not_built" } });
      expect(await ports.sender.sent(), "no code mail left this service").toEqual([]);
      expect(count(rig, "SELECT count(*) FROM verification WHERE identifier LIKE 'portal-code:%'"), "no code stored").toBe(codesBefore);
      expect(rig.sql(`SELECT coalesce(max(wrong_codes), 0) FROM sign_in_lockout WHERE email = '${DELVAUX_EMAIL}'`)[0]![0], "no wrong code counted against the address").toBe(lockBefore);
      const bad = await app.inject({ method: "POST", url: "/v1/portal/auth/code", payload: {} });
      expect(bad.statusCode, "control: a request that does not fit still answers 400 first").toBe(400);
    } finally {
      await app.close();
    }
  });
});
