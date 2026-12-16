import type { FastifyRequest } from "fastify";
import type { Clock } from "../ports/connectors.js";
import { tokenAuthenticatorFor, type TokenCall } from "../ports/v2/index.js";
import { setSession } from "./context.js";
import { requireDatabase, type CoreDatabase } from "./database.js";

/**
 * Bearer tokens that are not sessions (developer-platform.md DEV-07, DEV-17): a part registers a TokenAuthenticator
 * for the values it owns (by prefix, server/src/ports/v2/registries.ts). The core proves such a token in onRequest
 * (instead of the session lookup), sets the session of the person it acts as, and asks the token's own check of the
 * call in preHandler, BEFORE the scope and role checks, which then run unchanged on that session.
 */
const calls = new WeakMap<FastifyRequest, TokenCall>();

/**
 * The whole bearer value as sent (a developer JWT keeps its dots, a short key its length): the session token's own
 * shape check (session.ts bearerToken) runs only when no authenticator owns the value.
 */
function bearerValue(header: string | string[] | undefined): string | null {
  if (typeof header !== "string") return null;
  return /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1] ?? null;
}

/** True when this call's bearer value belongs to a registered authenticator and was proven (else the session path runs). */
export async function authenticateByToken(request: FastifyRequest, input: { db: CoreDatabase | null; clock: Clock }): Promise<boolean> {
  const token = bearerValue(request.headers.authorization);
  const auth = token === null ? undefined : tokenAuthenticatorFor(token);
  if (auth === undefined || token === null) return false;
  const call = await auth.authenticate({ db: requireDatabase(input.db), clock: input.clock, token });
  setSession(request, call.session, call.status);
  calls.set(request, call);
  return true;
}

/** The proven token of this call, or undefined for a session call. */
export const tokenCallOf = (request: FastifyRequest): TokenCall | undefined => calls.get(request);

/** The token's own check of this call (scope, read-only); nothing for a session call. */
export function checkTokenCall(request: FastifyRequest, route: { operationId: string | null; scope: string | null; write: boolean }): void {
  calls.get(request)?.check(route);
}
