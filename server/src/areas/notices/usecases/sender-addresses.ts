import { createHash, randomInt } from "node:crypto";
import { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import { randomBody } from "../../../core/ids.js";
import { ApiFailure, type UseCaseContext } from "../../../ports/index.js";
import { parsed } from "./list-notices.js";

/** notifications.md section 7: SENDER_CODE_LENGTH 6, SENDER_CODE_VALID_MINUTES 15, SENDER_CODE_MAX_WRONG 5 then 15 minutes locked. */
const CODE_LENGTH = 6;
const CODE_VALID_MINUTES = 15;
const MAX_WRONG = 5;
const LOCK_MINUTES = 15;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const AddBody = z.object({ email: z.email().max(254) }).strict();
const VerifyBody = z.object({ code: z.string().length(CODE_LENGTH) }).strict();
type Row = { id: string; email: string; verified_at: Date | null; code_sha256: string | null; code_expires_at: Date | null };

/** GET /v1/me/sender-addresses (listSenderAddresses): the person's own addresses with their state (screen 4.6). */
export async function listSenderAddresses(ctx: UseCaseContext) {
  const s = sessionOf(ctx);
  const rows = (await dbOf(ctx).pool.query<Row>(`SELECT id, email, verified_at, code_sha256, code_expires_at FROM sender_address WHERE organisation_id = $1 AND person_id = $2 ORDER BY email`, [s.organisationId, s.personId])).rows;
  return { items: rows.map((r) => ({ id: r.id, email: r.email, state: r.verified_at ? "verified" : "waiting_code", verified: r.verified_at !== null })) };
}

/**
 * POST /v1/me/sender-addresses (addSenderAddress, NOTE-18): the address waits for its six-character code, mailed to it
 * (into the local sink: no mail leaves the build). One address belongs to one person of the organisation (5.8).
 */
export async function addSenderAddress(ctx: UseCaseContext, body: unknown) {
  const b = parsed(AddBody, body, "body");
  const s = sessionOf(ctx);
  const email = b.email.toLowerCase();
  const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  const now = ctx.ports.clock.now();
  const expires = new Date(Date.parse(now) + CODE_VALID_MINUTES * 60_000).toISOString();
  const id = await withTransaction(dbOf(ctx), async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`sender_address:${s.organisationId}:${email}`]);
    const owner = (await client.query<{ id: string; person_id: string }>(`SELECT id, person_id FROM sender_address WHERE organisation_id = $1 AND lower(email) = $2`, [s.organisationId, email])).rows[0];
    if (owner && owner.person_id !== s.personId) throw new ApiFailure("conflict", "this address belongs to another person of the organisation");
    if (owner) {
      await client.query(`UPDATE sender_address SET code_sha256 = $2, code_expires_at = $3, verified_at = NULL WHERE id = $1`, [owner.id, sha(code), expires]);
      return owner.id;
    }
    const fresh = `sad_${randomBody(20)}`;
    await client.query(`INSERT INTO sender_address (id, organisation_id, person_id, email, code_sha256, code_expires_at, verified_at) VALUES ($1, $2, $3, $4, $5, $6, NULL)`, [fresh, s.organisationId, s.personId, email, sha(code), expires]);
    return fresh;
  });
  // Through the service's mail port: the sink by default (TRAMP_MAIL_LIVE is never set in a build or a test).
  const from = (await dbOf(ctx).pool.query<{ a: string | null }>(`SELECT notice_sender_address AS a FROM organisation WHERE id = $1`, [s.organisationId])).rows[0]?.a ?? "notices@tramp.example";
  await ctx.ports.mail.send({ from, to: email, subject: `Your tramp code: ${code}`, body: `Type ${code} in tramp to send receipts from this address. It works for ${CODE_VALID_MINUTES} minutes.`, attachments: [] });
  return { id, email, state: "waiting_code" };
}

/** POST /v1/me/sender-addresses/{senderAddressId}/verify (verifySenderAddress): 5 wrong codes lock the address for 15 minutes. */
export async function verifySenderAddress(ctx: UseCaseContext, params: { senderAddressId: string }, body: unknown) {
  const b = parsed(VerifyBody, body, "body");
  const s = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const row = (await db.query<Row>(`SELECT id, email, verified_at, code_sha256, code_expires_at FROM sender_address WHERE id = $1 AND organisation_id = $2 AND person_id = $3`, [params.senderAddressId, s.organisationId, s.personId])).rows[0];
  if (!row) throw notFound();
  const now = Date.parse(ctx.ports.clock.now());
  // The wrong-code count reuses version 1's lockout table (C13, C14) under its own key, so it never locks a sign-in,
  // and the key holds the organisation: a person of another organisation adding the same address cannot lock this one.
  const key = `sender:${s.organisationId}:${row.email}`;
  const lock = (await db.query<{ wrong_codes: number; locked_until: Date | null }>(`SELECT wrong_codes, locked_until FROM sign_in_lockout WHERE email = $1`, [key])).rows[0];
  if (lock?.locked_until && lock.locked_until.getTime() > now) {
    throw new ApiFailure("not_allowed", "too many wrong codes; try again later", { retryAfterSeconds: Math.ceil((lock.locked_until.getTime() - now) / 1000) });
  }
  const good = row.code_sha256 !== null && row.code_expires_at !== null && row.code_expires_at.getTime() > now && sha(b.code.toUpperCase()) === row.code_sha256;
  if (!good) {
    // The fifth wrong code still answers `invalid`; it locks the address, and the next try answers `not_allowed`.
    const wrong = (lock?.wrong_codes ?? 0) + 1;
    const lockedUntil = wrong >= MAX_WRONG ? new Date(now + LOCK_MINUTES * 60_000).toISOString() : null;
    await db.query(
      `INSERT INTO sign_in_lockout (email, wrong_codes, last_wrong_at, locked_until) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET wrong_codes = $2, last_wrong_at = $3, locked_until = $4`,
      [key, lockedUntil ? 0 : wrong, new Date(now).toISOString(), lockedUntil],
    );
    throw new ApiFailure("invalid", "This code is not right", { fields: [{ path: "/body/code", problem: "wrong code" }] });
  }
  await db.query(`UPDATE sender_address SET verified_at = $2, code_sha256 = NULL, code_expires_at = NULL WHERE id = $1`, [row.id, new Date(now).toISOString()]);
  await db.query(`DELETE FROM sign_in_lockout WHERE email = $1`, [key]);
  return { id: row.id, email: row.email, state: "verified" };
}

/** DELETE /v1/me/sender-addresses/{senderAddressId} (removeSenderAddress): the person's own address only. */
export async function removeSenderAddress(ctx: UseCaseContext, params: { senderAddressId: string }) {
  const s = sessionOf(ctx);
  const r = await dbOf(ctx).pool.query(`DELETE FROM sender_address WHERE id = $1 AND organisation_id = $2 AND person_id = $3`, [params.senderAddressId, s.organisationId, s.personId]);
  if ((r.rowCount ?? 0) === 0) throw notFound();
  return { id: params.senderAddressId, removed: true };
}
