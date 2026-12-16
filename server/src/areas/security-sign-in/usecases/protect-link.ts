import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { tokenHash } from "../secret-box.js";
import { protectTokenOf, useProtectToken } from "../stores/sign-in-store.js";
import type { ProtectRow } from "../stores/sign-in-store.js";
import { personById, resetSecondStep } from "../stores/person-store.js";
import { signOutEverywhereFor } from "./sign-out-everywhere.js";

/**
 * The "This was not me" link of a sign-in alert (SEC-21, H12). It never opens a session. An unknown token answers
 * 404 "unknown link", a used one "link already used", one older than PROTECT_LINK_HOURS "link expired".
 */
async function liveLink(ctx: UseCaseContext, token: unknown): Promise<{ hash: string; row: ProtectRow }> {
  const now = Date.parse(ctx.ports.clock.now());
  const hash = typeof token === "string" && token.length >= 16 ? tokenHash(token) : "";
  const row = hash === "" ? null : await protectTokenOf(dbOf(ctx), hash);
  if (row === null) throw new ApiFailure("not_found", "unknown link");
  if (row.usedAt !== null) throw new ApiFailure("not_found", "link already used");
  if (Date.parse(row.expiresAt) <= now) throw new ApiFailure("not_found", "link expired");
  return { hash, row };
}

/** GET /v1/auth/protect/{token} (getProtect): the two choices of a live link and when it ends. */
export async function getProtect(ctx: UseCaseContext, token: unknown): Promise<{ choices: Array<"sign_out" | "sign_out_and_reset">; expiresAt: string }> {
  const { row } = await liveLink(ctx, token);
  return { choices: ["sign_out", "sign_out_and_reset"], expiresAt: row.expiresAt };
}

/**
 * POST /v1/auth/protect/{token} (useProtect): "Sign out everywhere", or that and "reset my second step" (the
 * person's apps removed, their trusted devices revoked, every trust before now ended). Used once.
 */
export async function useProtect(ctx: UseCaseContext, token: unknown, choice: unknown): Promise<{ done: true; choice: string; sessionsEnded: number }> {
  if (choice !== "sign_out" && choice !== "sign_out_and_reset") {
    throw new ApiFailure("invalid", "choice is sign_out or sign_out_and_reset", { fields: [{ path: "/choice", problem: "sign_out or sign_out_and_reset" }] });
  }
  const { hash, row } = await liveLink(ctx, token);
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  if (!(await useProtectToken(db, hash, now))) throw new ApiFailure("not_found", "link already used");
  const person = await personById(db, { organisationId: row.organisationId, personId: row.personId });
  if (person === null) throw new ApiFailure("not_found", "unknown link");
  if (choice === "sign_out_and_reset") await resetSecondStep(db, { organisationId: person.organisationId, personId: person.id }, now);
  const ended = await signOutEverywhereFor(ctx, person, choice === "sign_out" ? "auth.signed_out_everywhere" : "auth.second_step_reset");
  return { done: true, choice, sessionsEnded: ended };
}
