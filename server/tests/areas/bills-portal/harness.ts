/**
 * The harness of the supplier portal tests (docs/spec/bill-pay.md 4.13, rows BILL-74 to BILL-79). One rig per spec
 * file: the real service on its own scratch database with the version 1 demo seed of 17 Nov 2026, the sign-in code
 * mail in the sender's sink. Each request names its path as the route table does (contracts/src/v2/route-table.ts,
 * file v2-bills-portal), so a renamed route fails here.
 */
import { createHash } from "node:crypto";
import { expect } from "vitest";
import { openDatabase } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import { startRig } from "../../high-risk/rig.js";
import type { Answer, Rig } from "../../high-risk/rig.js";

export { CAMILLE, count, fixtureFile, lit, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
export type { Answer, Rig };

/** Delvaux's billing email in the version 1 seed (server/seed/data/group.ts). */
export const DELVAUX_EMAIL = "facturatie@delvaux-transport.example";
export const DELVAUX = "sup_delvaux01";
export const ELEC = "sup_elecbenel";
/** Delvaux DT-2026-118, €1,633.46, Aurore, stage to_approve (step 1 of 2). */
export const BILL_DELVAUX = "bill_dt2026118";
/** Elec Benelux EB-5521, €1,092.18, Aurore, stage to_pay. */
export const BILL_ELEC = "bill_eb5521000";
export const AURORE = "ent_aurore01";

/** Every code the sender's sink holds for this address, oldest first. */
export async function codesFor(rig: Rig, email: string): Promise<string[]> {
  return (await rig.ports.sender.sent()).filter((s) => s.to.toLowerCase() === email.toLowerCase()).map((s) => s.code);
}

/** The newest code the sender's sink holds for this address, or null. */
export async function codeFor(rig: Rig, email: string): Promise<string | null> {
  const mine = await codesFor(rig, email);
  return mine[mine.length - 1] ?? null;
}

/**
 * Asks a portal code and returns the NEW one the sink received (fails when none arrived, so a test never goes on
 * with an older code, a version 1 code included).
 */
export async function newPortalCode(rig: Rig, email: string): Promise<string> {
  const before = (await codesFor(rig, email)).length;
  const asked = await rig.call("POST", "/v1/portal/auth/code", { body: { email } });
  expect(asked.status, `createCode for ${email}: ${asked.text.slice(0, 200)}`).toBe(201);
  const after = await codesFor(rig, email);
  expect(after.length, `a new portal code for ${email} reached the sink`).toBe(before + 1);
  return after[after.length - 1]!;
}

/** A portal session for `email`: a new code, then createSession. Returns the bearer token. */
export async function portalSignIn(rig: Rig, email: string): Promise<{ token: string; body: Record<string, unknown> }> {
  const code = await newPortalCode(rig, email);
  const opened = await rig.call("POST", "/v1/portal/auth/session", { body: { email, code } });
  expect(opened.status, `createSession for ${email}: ${opened.text.slice(0, 300)}`).toBe(201);
  const body = opened.body as Record<string, unknown>;
  expect(typeof body.token, "the portal session carries a token").toBe("string");
  return { token: body.token as string, body };
}

/** The SHA-256 (hex) a token is stored under: the portal never keeps the token itself. */
export function sha256(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The error word of a refusal (null when the answer is no error body). */
export function errorCode(a: Answer): string | null {
  return (a.body as { error?: { code?: string } } | null)?.error?.code ?? null;
}

/** The refusal's status and word, as one string, for one readable assertion. */
export function refusal(a: Answer): string {
  return `${a.status} ${errorCode(a)}`;
}

/** The items of a portal list answer. */
export function itemsOf(a: Answer): Array<Record<string, unknown>> {
  const items = (a.body as { items?: unknown } | null)?.items;
  expect(Array.isArray(items), `the answer has items: ${a.text.slice(0, 200)}`).toBe(true);
  return items as Array<Record<string, unknown>>;
}

/** Every rig needs a database; without TRAMP_DATABASE_URL the portal cannot run at all. */
export function needsDatabase(): boolean {
  return typeof process.env.TRAMP_DATABASE_URL === "string" && process.env.TRAMP_DATABASE_URL.length > 0;
}

/** A suite title that says why it is skipped when no database is given: the skip is never silent. */
export function dbTitle(title: string): string {
  return needsDatabase() ? title : `${title} [SKIPPED: TRAMP_DATABASE_URL is not set]`;
}

/** The rig on its own scratch database; with TRAMP_DATABASE_URL set and no database made, it fails, never skips. */
export async function startPortalRig(name: string): Promise<Rig> {
  const rig = await startRig({ name, seed: true });
  if (!rig.dbUrl) throw new Error(`no scratch database although TRAMP_DATABASE_URL is set: ${rig.setupLog.join(" | ")}`);
  return rig;
}

/** A pool on the rig's database, for the functions other parts call (api.ts). */
export function openPortalDb(rig: Rig): CoreDatabase {
  const db = openDatabase(rig.env, (message, err) => console.error(message, err));
  if (db === null) throw new Error("the rig has no database");
  return db;
}

/** The event rows of one record: action, subject type, subject id, entity id, person id empty, detail. */
export function eventsOf(rig: Rig, recordId: string): string[][] {
  return rig.sql(
    `SELECT action, coalesce(subject_type, '-'), coalesce(subject_id, '-'), coalesce(entity_id, '-'), (person_id IS NULL)::text, detail::text FROM event_log WHERE record_id = '${recordId.replace(/'/g, "")}' ORDER BY at, id`,
  );
}

/**
 * Runs `work` while the database refuses every event row of `action` (a trigger on this test database only), so a
 * test sees whether the write and its event row are one transaction: the write must be gone too.
 */
export async function withEventRefused<T>(rig: Rig, action: string, work: () => Promise<T>): Promise<T> {
  const safe = action.replace(/[^A-Za-z]/g, "");
  rig.sql(`CREATE OR REPLACE FUNCTION bp_refuse_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = '${safe}' THEN RAISE EXCEPTION 'bills-portal test: event row refused'; END IF; RETURN NEW; END $$`);
  rig.sql(`CREATE TRIGGER bp_refuse_event BEFORE INSERT ON event_log FOR EACH ROW EXECUTE FUNCTION bp_refuse_event()`);
  try {
    return await work();
  } finally {
    rig.sql(`DROP TRIGGER IF EXISTS bp_refuse_event ON event_log`);
  }
}
