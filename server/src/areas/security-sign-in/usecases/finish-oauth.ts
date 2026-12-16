import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { signInDeps } from "../deps.js";
import type { Origin } from "../device.js";
import { methodsFor } from "../methods.js";
import { readSigned } from "../secret-box.js";
import { personOfEmail } from "../stores/person-store.js";
import { readSecuritySetting } from "../stores/settings-store.js";
import { afterFirstStep, refuse } from "./complete-sign-in.js";
import type { SignInAnswer } from "./complete-sign-in.js";
import { callbackUrl } from "./start-sign-in.js";

const NAMES = { google: "Google", microsoft: "Microsoft" } as const;

function stateOf(key: Buffer, signed: string, provider: "google" | "microsoft", nowMs: number): { deviceHash: string | null } | null {
  const v = readSigned(key, signed) as { p?: unknown; d?: unknown; exp?: unknown } | null;
  if (v === null || v.p !== provider || typeof v.exp !== "number" || v.exp <= nowMs) return null;
  return { deviceHash: typeof v.d === "string" ? v.d : null };
}

/**
 * GET /v1/auth/oauth/{provider}/callback (finishOAuth, SEC-01 and SEC-02). The provider says which account signed
 * in; tramp matches the PERSON by that email. Refusals, all `not_allowed`: a state tramp did not sign or that has
 * expired (rule R10: tramp accepts no sign-in started at the provider), a provider this copy has not set up, an
 * account no organisation knows ("no access", and no person is ever created: H10), a method off for the role.
 */
export async function finishOAuth(
  ctx: UseCaseContext,
  input: { provider: string; code: unknown; state: unknown; origin: Omit<Origin, "deviceHash"> },
): Promise<SignInAnswer> {
  if (input.provider !== "google" && input.provider !== "microsoft") throw new ApiFailure("not_allowed", "sign-in with this provider is not offered");
  const provider = input.provider;
  const state = typeof input.state === "string" ? stateOf(signInDeps().secretKey(ctx.env), input.state, provider, Date.parse(ctx.ports.clock.now())) : null;
  if (state === null) throw new ApiFailure("not_allowed", "this sign-in was not started at tramp, or it has expired: start again");
  if (typeof input.code !== "string" || input.code.length === 0) throw new ApiFailure("not_allowed", `${NAMES[provider]} sent no code`);
  const sso = signInDeps().sso(provider, ctx.env);
  if (sso === null) throw new ApiFailure("not_allowed", `${NAMES[provider]} sign-in is not set up on this copy`);
  let account: { email: string };
  try {
    account = await sso.exchange({ code: input.code, redirectUri: callbackUrl(ctx.env.TRAMP_PUBLIC_URL, provider) });
  } catch (error) {
    throw new ApiFailure("not_allowed", `${NAMES[provider]} did not confirm the account: ${(error as Error).message}`);
  }
  const db = dbOf(ctx);
  const origin: Origin = { ...input.origin, deviceHash: state.deviceHash };
  const person = await personOfEmail(db, account.email);
  if (person === null) throw new ApiFailure("not_allowed", "no access");
  const setting = await readSecuritySetting(db, person.organisationId);
  const allowed = methodsFor({ roleKey: person.roleKey, saved: setting.methodsByRole, isException: setting.methodExceptions.includes(person.id) });
  if (!allowed.includes(provider)) return refuse(ctx, db, person, provider, origin, ctx.ports.clock.now(), `${NAMES[provider]} sign-in is off for your role`);
  return afterFirstStep(ctx, db, person, provider, origin);
}
