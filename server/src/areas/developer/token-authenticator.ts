import type { CoreDatabase } from "../../core/index.js";
import type { TokenAuthenticator } from "../../ports/v2/index.js";
import { scopeOfCall } from "./domain/route-scopes.js";
import { authenticateDevToken, isDevTokenValue } from "./usecases/authenticate-dev-token.js";
import { requireTokenScope } from "./usecases/require-token-scope.js";

/**
 * The developer-token authenticator (core seam: server/src/ports/v2 registerTokenAuthenticator). The core calls it for
 * every bearer value starting with a developer token prefix (DEV-12), BEFORE its session lookup; the call then runs
 * as the person the token acts for, and `check` runs BEFORE the role and scope checks (DEV-17): the token's scope
 * (from the route table, else this part's own routes), and the read-only rule (DEV-29). A route with no scope is closed
 * to tokens.
 */
export const developerTokenAuthenticator: TokenAuthenticator = {
  name: "developer",
  matches: isDevTokenValue,
  async authenticate({ db, clock, token }) {
    const auth = await authenticateDevToken(db as CoreDatabase, clock, token);
    return {
      session: auth.session,
      status: auth.status,
      actor: { type: auth.token.linkId !== null ? "ai" : "developer_key", id: auth.token.appId ?? auth.token.linkId, tokenId: auth.token.id, actsForId: auth.token.actsAs },
      check(call) {
        requireTokenScope(auth, { scope: scopeOfCall(call), write: call.write });
      },
    };
  },
};
