/**
 * The portal's sign-in codes: the twin of version 1's (server/src/usecases/request-code.ts) under its OWN identifier
 * `portal-code:<email>` in Better Auth's `verification` table, so a person's sign-in code never opens the portal and
 * a portal code never opens a person's session. The wrong-code count is the address's version 1 `sign_in_lockout`
 * row: 5 wrong codes on either surface lock the address on both for 15 minutes (C13, C14).
 * The table keeps an HMAC-SHA256 of the code under a key outside the database, derived from TRAMP_SECRET_KEY: a
 * database reader cannot try the million codes against it. Without the setting there is no key and the portal sign-in
 * answers not_built (server/src/ports/env.ts: "Absent: those features answer not_built"), as the webhooks do.
 */
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type pg from "pg";
import { withTransaction } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { randomBody } from "../../../core/ids.js";
import { ApiFailure } from "../../../ports/index.js";
import type { Clock, Ports, ServerEnv } from "../../../ports/index.js";
import { SIGN_IN_CODE_VALID_MINUTES, SIGN_IN_LOCK_MINUTES, SIGN_IN_MAX_WRONG_CODES, SIGN_IN_RESEND_SECONDS } from "../../../usecases/request-code.js";

const MINUTE_MS = 60_000;
const identifierOf = (email: string): string => `portal-code:${email}`;
/** The key of the code hashes, derived from TRAMP_SECRET_KEY with its own label; null without the setting. */
export function portalCodeKey(env: Pick<ServerEnv, "TRAMP_SECRET_KEY">): Buffer | null {
  return env.TRAMP_SECRET_KEY === undefined ? null : createHash("sha256").update(`tramp portal sign-in codes\n${env.TRAMP_SECRET_KEY}`).digest();
}
const hashOf = (key: Buffer, email: string, code: string): string => createHmac("sha256", key).update(`portal:${email}:${code}`).digest("hex");
const locked = (until: Date, nowMs: number): ApiFailure =>
  new ApiFailure("not_allowed", "too many wrong sign-in codes for this address", { retryAfterSeconds: Math.max(1, Math.ceil((until.getTime() - nowMs) / 1000)) });
const wrongCode = (): ApiFailure => new ApiFailure("invalid", "this sign-in code is wrong or has expired", { fields: [{ path: "/code", problem: "wrong or expired code" }] });

/** Stores a new code (hash only) and mails it; within 60 s of an unused code nothing leaves ("held"). */
export async function sendPortalCode(db: CoreDatabase, ports: Pick<Ports, "clock" | "sender">, email: string, key: Buffer): Promise<"sent" | "held"> {
  const nowMs = Date.parse(ports.clock.now());
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const issued = await withTransaction(db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [identifierOf(email)]);
    const lock = (await client.query<{ locked_until: Date | null }>(`SELECT locked_until FROM sign_in_lockout WHERE email = $1`, [email])).rows[0];
    if (lock?.locked_until && lock.locked_until.getTime() > nowMs) return { refused: locked(lock.locked_until, nowMs) };
    const last = (await client.query<{ created: Date }>(`SELECT "createdAt" AS created FROM verification WHERE identifier = $1 AND "expiresAt" > $2 ORDER BY "createdAt" DESC LIMIT 1`, [identifierOf(email), new Date(nowMs)])).rows[0];
    if (last && nowMs - last.created.getTime() < SIGN_IN_RESEND_SECONDS * 1000) return { rowId: null };
    await client.query(`DELETE FROM verification WHERE identifier = $1`, [identifierOf(email)]);
    const rowId = randomBody(32);
    await client.query(`INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $5)`, [
      rowId,
      identifierOf(email),
      hashOf(key, email, code),
      new Date(nowMs + SIGN_IN_CODE_VALID_MINUTES * MINUTE_MS),
      new Date(nowMs),
    ]);
    return { rowId };
  });
  if ("refused" in issued) throw issued.refused;
  if (issued.rowId === null) return "held";
  try {
    await ports.sender.sendCode({ to: email, code, purpose: "sign_in", organisationName: null });
  } catch (error) {
    await db.pool.query(`DELETE FROM verification WHERE id = $1`, [issued.rowId]);
    throw error;
  }
  return "sent";
}

/**
 * Checks a code under the address lock; a right code runs `work` with the same transaction, so the sign-in's rows and
 * its event rows are written, and the code used up, together or not at all.
 */
export async function usePortalCode<T>(db: CoreDatabase, clock: Clock, input: { email: string; code: string }, key: Buffer, work: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const { email } = input;
  const nowMs = Date.parse(clock.now());
  const outcome = await withTransaction(db, async (client): Promise<{ refused: ApiFailure } | { result: T }> => {
    await client.query(`INSERT INTO sign_in_lockout (email) VALUES ($1) ON CONFLICT (email) DO NOTHING`, [email]);
    const lock = (await client.query<{ wrong_codes: number; locked_until: Date | null }>(`SELECT wrong_codes, locked_until FROM sign_in_lockout WHERE email = $1 FOR UPDATE`, [email])).rows[0];
    if (lock?.locked_until && lock.locked_until.getTime() > nowMs) return { refused: locked(lock.locked_until, nowMs) };
    const stored = (await client.query<{ value: string; expires: Date }>(`SELECT value, "expiresAt" AS expires FROM verification WHERE identifier = $1 ORDER BY "createdAt" DESC LIMIT 1`, [identifierOf(email)])).rows[0];
    const want = Buffer.from(hashOf(key, email, input.code));
    const right = stored !== undefined && stored.expires.getTime() > nowMs && stored.value.length === want.length && timingSafeEqual(Buffer.from(stored.value), want);
    if (!right) {
      const wrong = (lock?.locked_until ? 0 : (lock?.wrong_codes ?? 0)) + 1;
      const until = wrong >= SIGN_IN_MAX_WRONG_CODES ? new Date(nowMs + SIGN_IN_LOCK_MINUTES * MINUTE_MS) : null;
      await client.query(`UPDATE sign_in_lockout SET wrong_codes = $2, last_wrong_at = $3, locked_until = $4 WHERE email = $1`, [email, wrong, new Date(nowMs), until]);
      if (until) {
        await client.query(`DELETE FROM verification WHERE identifier = $1`, [identifierOf(email)]);
        return { refused: locked(until, nowMs) };
      }
      return { refused: wrongCode() };
    }
    const result = await work(client);
    await client.query(`DELETE FROM verification WHERE identifier = $1`, [identifierOf(email)]);
    await client.query(`DELETE FROM sign_in_lockout WHERE email = $1`, [email]);
    return { result };
  });
  if ("refused" in outcome) throw outcome.refused;
  return outcome.result;
}

export { wrongCode };
