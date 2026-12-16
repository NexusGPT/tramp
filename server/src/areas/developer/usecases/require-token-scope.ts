import { ApiFailure } from "../../../ports/http.js";
import { scopeAllows } from "../domain/scopes.js";
import type { DevTokenAuth } from "./authenticate-dev-token.js";

/**
 * The FIRST of the three checks of a call made with a developer token (DEV-17, rule 6.7): the token's scopes, then the
 * person's RIGHTS (the core's requireRight on auth.session), then the entities (the core's scope check on
 * auth.session.entityIds). A read-only connection (DEV-29) holds only `:read` scopes and is refused every write here,
 * whatever scope a route names. `needed` is the route's scope from the route table (rule 6.7: the `scope` mark).
 */
export function requireTokenScope(auth: Pick<DevTokenAuth, "scopes" | "readOnly">, needed: { scope: string | null; write: boolean }): void {
  if (needed.write && auth.readOnly) throw new ApiFailure("not_allowed", "read-only connection: a write is refused");
  if (needed.scope === null) throw new ApiFailure("not_allowed", "this request is not open to developer tokens (it is not marked public)");
  if (!scopeAllows(auth.scopes, needed.scope)) throw new ApiFailure("not_allowed", `this token holds no ${needed.scope}`);
}
