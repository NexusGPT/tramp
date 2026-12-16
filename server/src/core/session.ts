import { brusselsDateTime } from "../ports/clock.js";
import type { Clock } from "../ports/connectors.js";
import type { CoreDatabase } from "./database.js";
import { randomBody } from "./ids.js";

/** docs/CONSTANTS.md C16 SESSION_DAYS: a session opened today is refused after this many days. */
export const SESSION_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * The session token travels as `Authorization: Bearer <token>`. It is the `token` column of the sign-in
 * library's `session` table (Better Auth 1.7.30), looked up as is: 32 random letters and digits, the whole
 * secret. Better Auth's bearer plugin may hand out the same token signed (`<token>.<signature>`): the part
 * before the first dot is the token, and the lookup alone decides (an unknown or expired token is refused).
 * Returns null for a missing header, another scheme or a malformed token.
 */
export function bearerToken(header: string | string[] | undefined): string | null {
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match?.[1]) return null;
  let raw = match[1];
  try {
    raw = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const token = raw.split(".")[0] ?? "";
  return /^[A-Za-z0-9_-]{20,200}$/.test(token) ? token : null;
}

/**
 * The person a sign-in email opens, in ONE rule shared by the session check and the session opener:
 * a person row with that email (case ignored) that is not removed nor inactive (an inactive person is signed out,
 * H4; CORE-SEAMS-V2 "An inactive person is signed out"); an active row before an invited one, then
 * the oldest. tramp serves one organisation per copy, so a second row exists only when one email was invited
 * into two organisations of the same copy: both rows are that person's own, the rule only makes the pick stable.
 */
const PERSON_OF_EMAIL = `
  SELECT id, organisation_id, status FROM person
  WHERE lower(email) = lower($1) AND status NOT IN ('removed', 'inactive')
  ORDER BY (status = 'active') DESC, created_at, id LIMIT 1`;

/** The person behind a live session, or null (unknown token, expired, or no person row any more). */
export async function personOfToken(db: CoreDatabase, token: string, clock: Clock): Promise<string | null> {
  const found = await db.pool.query<{ email: string; expires_at: Date }>(
    `SELECT u.email, s."expiresAt" AS expires_at FROM "session" s JOIN "user" u ON u.id = s."userId" WHERE s.token = $1`,
    [token],
  );
  const row = found.rows[0];
  if (!row || row.expires_at.getTime() <= Date.parse(clock.now())) return null;
  const person = await db.pool.query<{ id: string }>(PERSON_OF_EMAIL, [row.email]);
  return person.rows[0]?.id ?? null;
}

export interface OpenedSession {
  token: string;
  /** ISO 8601 instant with the Europe/Brussels offset (docs/CONTRACT.md "## Dates"). */
  expiresAt: string;
  personId: string;
  organisationId: string;
}

/**
 * Opens a session for an email whose code was checked (api-auth open-session, api-organisation sign-up, and the
 * seed's `npm run session`). Refuses (null) an email with no person or only removed or inactive ones. An invited person
 * becomes active here: "active" means "signed in at least once" (PersonStatus). One transaction: the sign-in
 * user row (created when missing), the person's status and the session row land together or not at all.
 */
export async function openSessionFor(db: CoreDatabase, clock: Clock, input: { email: string; name: string }): Promise<OpenedSession | null> {
  const email = input.email.trim().toLowerCase();
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const person = (await client.query<{ id: string; organisation_id: string; status: string }>(PERSON_OF_EMAIL, [email])).rows[0];
    if (!person) {
      await client.query("ROLLBACK");
      return null;
    }
    if (person.status === "invited") await client.query(`UPDATE person SET status = 'active' WHERE id = $1`, [person.id]);
    const now = new Date(Date.parse(clock.now()));
    const user = await client.query<{ id: string }>(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $2, $3, true, $4, $4)
       ON CONFLICT (email) DO UPDATE SET "updatedAt" = EXCLUDED."updatedAt", "emailVerified" = true RETURNING id`,
      [randomBody(32), input.name, email, now],
    );
    const token = randomBody(32);
    const expires = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
    await client.query(`INSERT INTO "session" (id, token, "expiresAt", "createdAt", "updatedAt", "userId") VALUES ($1, $2, $3, $4, $4, $5)`, [
      randomBody(32),
      token,
      expires,
      now,
      user.rows[0]?.id,
    ]);
    await client.query("COMMIT");
    return { token, expiresAt: brusselsDateTime(expires), personId: person.id, organisationId: person.organisation_id };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Ends one session (DELETE /v1/auth/session). True when a session row was removed. */
export async function endSession(db: CoreDatabase, token: string): Promise<boolean> {
  const done = await db.pool.query(`DELETE FROM "session" WHERE token = $1`, [token]);
  return (done.rowCount ?? 0) > 0;
}
