import type { V2 } from "@tramp/contracts";
import { loadSession } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import type { PersonStatus } from "@tramp/contracts";
import type { Clock, Session } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getApp } from "../adapters/dev-app-store.js";
import { tokenByHash, touchToken } from "../adapters/dev-token-store.js";
import { isPast } from "../domain/basics.js";
import { TOKEN_PREFIX } from "../domain/constants.js";
import { sha256 } from "../domain/secrets.js";

/** A developer token proven for one call: the session of the person it acts as, and what the token itself allows. */
export interface DevTokenAuth {
  token: V2.DevToken;
  /** The session of `acts_as`, computed fresh (entitiesInScope of THAT person): a token never sees more than its person. */
  session: Session;
  status: PersonStatus;
  scopes: readonly string[];
  readOnly: boolean;
}

const ACCESS_PREFIXES: readonly string[] = [TOKEN_PREFIX.orgToken, TOKEN_PREFIX.userToken, TOKEN_PREFIX.orgJwt, TOKEN_PREFIX.userJwt];

/** True when a bearer value is a tramp developer token by its prefix (DEV-12), so the core knows whose check it is. */
export function isDevTokenValue(value: string): boolean {
  return ACCESS_PREFIXES.some((p) => value.startsWith(p));
}

const signedOut = (why: string) => new ApiFailure("signed_out", why);

/**
 * THE check of a developer token on a call (section 7.5): an unknown, revoked or expired token, a token of a paused or
 * terminated app, or a token whose person is removed answers 401 `signed_out` at once. On success the token's last use
 * is written. This is the function the core's token authenticator calls (handoff "Core seams"); the scope and the
 * read-only rule come after it (require-token-scope.ts), then the person's RIGHTS, then the entities (DEV-17).
 */
export async function authenticateDevToken(db: CoreDatabase, clock: Clock, presented: string): Promise<DevTokenAuth> {
  if (!isDevTokenValue(presented)) throw signedOut("not a tramp developer token");
  const now = clock.now();
  const token = await tokenByHash(db.pool, sha256(presented));
  if (token === null || token.kind !== "access") throw signedOut("unknown token");
  if (token.revokedAt !== null) throw signedOut("this token was revoked");
  if (isPast(token.expiresAt, now)) throw signedOut("this token has ended");
  if (token.appId !== null) {
    const app = await getApp(db.pool, token.organisationId, token.appId);
    if (app === null || app.state !== "active") throw signedOut(`the app of this token is ${app?.state ?? "gone"}`);
  }
  if (token.actsAs === null) throw signedOut("an agent token is checked by the agent part (ai-agents.md AI-90)");
  const loaded = await loadSession(db, token.actsAs);
  if (loaded === null || loaded.session.organisationId !== token.organisationId) throw signedOut("the person of this token is no longer active");
  await touchToken(db.pool, token.organisationId, token.id, now);
  return { token, session: loaded.session, status: loaded.status, scopes: token.scopes, readOnly: token.readOnly };
}
