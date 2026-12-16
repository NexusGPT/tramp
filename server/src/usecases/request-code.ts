import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { AuthApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, withTransaction } from "../core/index.js";
import type { CoreDatabase } from "../core/index.js";
import { randomBody } from "../core/ids.js";
import { ApiFailure } from "../ports/index.js";
import type { Clock, Ports, RouteInput, UseCaseContext } from "../ports/index.js";

/** docs/CONSTANTS.md C13: the 5th wrong code locks the address. */
export const SIGN_IN_MAX_WRONG_CODES = 5;
/** docs/CONSTANTS.md C14. */
export const SIGN_IN_LOCK_MINUTES = 15;
/** docs/CONSTANTS.md C15 `[proposed]`. */
export const SIGN_IN_CODE_VALID_MINUTES = 10;
/** ios-sign-in's SIGN_IN_RESEND_SECONDS (the phone waits 60 s before "Send again"); row handed back for docs/CONSTANTS.md. */
export const SIGN_IN_RESEND_SECONDS = 60;
const MINUTE_MS = 60_000;

/** Codes: Better Auth's `verification` table, one row per address, value = SHA-256 of address and code (never the code). */
const identifierOf = (email: string): string => `sign-in-code:${email}`;
const hashOf = (email: string, code: string): string => createHash("sha256").update(`${email}:${code}`).digest("hex");
export const normalEmail = (email: string): string => email.trim().toLowerCase();

const lockedFor = (lockedUntil: Date, nowMs: number): ApiFailure =>
  new ApiFailure("not_allowed", "too many wrong sign-in codes for this address", { retryAfterSeconds: Math.max(1, Math.ceil((lockedUntil.getTime() - nowMs) / 1000)) });

/**
 * THE way a sign-in code leaves, shared by requestCode and invitePerson (api-settings, purpose "invite"). The code
 * is stored BEFORE the mail leaves (a crash never leaves a code nobody can check), and a mail that fails is taken
 * back (the error passes through) so the 60 s wait does not hold a code that never arrived. Within 60 s of an
 * unused code no second mail leaves: "held". A locked address throws not_allowed with retryAfterSeconds.
 */
export async function sendSignInCode(
  db: CoreDatabase,
  ports: Pick<Ports, "clock" | "sender">,
  input: { email: string; purpose: "sign_in" | "sign_up" | "invite"; organisationName: string | null },
): Promise<"sent" | "held"> {
  const email = normalEmail(input.email);
  const nowMs = Date.parse(ports.clock.now());
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const issued = await withTransaction(db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [identifierOf(email)]);
    const lock = (await client.query<{ locked_until: Date | null }>(`SELECT locked_until FROM sign_in_lockout WHERE email = $1`, [email])).rows[0];
    if (lock?.locked_until && lock.locked_until.getTime() > nowMs) return { refused: lockedFor(lock.locked_until, nowMs) };
    const last = (
      await client.query<{ created: Date }>(`SELECT "createdAt" AS created FROM verification WHERE identifier = $1 AND "expiresAt" > $2 ORDER BY "createdAt" DESC LIMIT 1`, [
        identifierOf(email),
        new Date(nowMs),
      ])
    ).rows[0];
    if (last && nowMs - last.created.getTime() < SIGN_IN_RESEND_SECONDS * 1000) return { rowId: null };
    await client.query(`DELETE FROM verification WHERE identifier = $1`, [identifierOf(email)]);
    const rowId = randomBody(32);
    await client.query(`INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $5)`, [
      rowId,
      identifierOf(email),
      hashOf(email, code),
      new Date(nowMs + SIGN_IN_CODE_VALID_MINUTES * MINUTE_MS),
      new Date(nowMs),
    ]);
    return { rowId };
  });
  if ("refused" in issued) throw issued.refused;
  if (issued.rowId === null) return "held";
  try {
    await ports.sender.sendCode({ to: email, code, purpose: input.purpose, organisationName: input.organisationName });
  } catch (error) {
    await db.pool.query(`DELETE FROM verification WHERE id = $1`, [issued.rowId]);
    throw error;
  }
  return "sent";
}

/**
 * POST /v1/auth/code (open). The SAME answer and the same work for every address, known or not (no account
 * listing): a held code and a sent one both answer {sent:true}; the mail names no organisation.
 */
export async function requestCode(ctx: UseCaseContext, input: RouteInput<undefined, undefined, z.infer<typeof AuthApi.RequestCodeBody>>): Promise<z.infer<typeof AuthApi.RequestCodeResponse>> {
  await sendSignInCode(dbOf(ctx), ctx.ports, { email: input.body.email, purpose: input.body.purpose, organisationName: null });
  return { sent: true };
}

/**
 * THE check of a sign-in code, shared by openSession and createOrganisation (api-organisation), under one lock of
 * the address (its sign_in_lockout row, FOR UPDATE): a locked address → not_allowed + retryAfterSeconds; a wrong,
 * expired or never-sent code → invalid, counted, and the 5th locks the address for 15 minutes and drops the code;
 * a right code runs `work(email)` and is used up ONLY when work succeeds (a needs_organisation thrown by work
 * keeps it). Two calls with one code: the second waits for the lock, then finds no code (invalid).
 */
export async function useSignInCode<T>(db: CoreDatabase, clock: Clock, input: { email: string; code: string }, work: (email: string) => Promise<T>): Promise<T> {
  const email = normalEmail(input.email);
  const nowMs = Date.parse(clock.now());
  const outcome = await withTransaction(db, async (client): Promise<{ refused: ApiFailure } | { result: T }> => {
    await client.query(`INSERT INTO sign_in_lockout (email) VALUES ($1) ON CONFLICT (email) DO NOTHING`, [email]);
    const lock = (await client.query<{ wrong_codes: number; locked_until: Date | null }>(`SELECT wrong_codes, locked_until FROM sign_in_lockout WHERE email = $1 FOR UPDATE`, [email])).rows[0];
    if (lock?.locked_until && lock.locked_until.getTime() > nowMs) return { refused: lockedFor(lock.locked_until, nowMs) };
    const stored = (await client.query<{ value: string; expires: Date }>(`SELECT value, "expiresAt" AS expires FROM verification WHERE identifier = $1 ORDER BY "createdAt" DESC LIMIT 1`, [identifierOf(email)])).rows[0];
    const want = Buffer.from(hashOf(email, input.code));
    const right = stored !== undefined && stored.expires.getTime() > nowMs && stored.value.length === want.length && timingSafeEqual(Buffer.from(stored.value), want);
    if (!right) {
      const wrong = (lock?.locked_until ? 0 : (lock?.wrong_codes ?? 0)) + 1;
      const lockedUntil = wrong >= SIGN_IN_MAX_WRONG_CODES ? new Date(nowMs + SIGN_IN_LOCK_MINUTES * MINUTE_MS) : null;
      await client.query(`UPDATE sign_in_lockout SET wrong_codes = $2, last_wrong_at = $3, locked_until = $4 WHERE email = $1`, [email, wrong, new Date(nowMs), lockedUntil]);
      if (lockedUntil) {
        await client.query(`DELETE FROM verification WHERE identifier = $1`, [identifierOf(email)]);
        return { refused: lockedFor(lockedUntil, nowMs) };
      }
      return { refused: new ApiFailure("invalid", "this sign-in code is wrong or has expired", { fields: [{ path: "/code", problem: "wrong or expired code" }] }) };
    }
    const result = await work(email);
    await client.query(`DELETE FROM verification WHERE identifier = $1`, [identifierOf(email)]);
    await client.query(`DELETE FROM sign_in_lockout WHERE email = $1`, [email]);
    return { result };
  });
  if ("refused" in outcome) throw outcome.refused;
  return outcome.result;
}
