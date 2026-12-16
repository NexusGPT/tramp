import type pg from "pg";
import type { Session } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getAppByClientId } from "../adapters/dev-app-store.js";
import { allowedRedirects } from "../adapters/redirect-allowlist-store.js";
import { redirectAllowed } from "../domain/redirect.js";

const notValid = (why: string) => new ApiFailure("invalid", `This link is not valid: ${why}`);

/** A scope written as a sentence for the consent page (section 4.3: "Read bills of the centres you can see"). */
export function scopeSentence(scope: string): string {
  const [resource = "", level = ""] = scope.split(":");
  const what = resource.replace(/_/g, " ");
  return level === "write" ? `Read and change ${what} of the companies you can see` : `Read ${what} of the companies you can see`;
}

/**
 * GET /v1/oauth/authorize (openConsent, DEV-08, DEV-32): the facts of the consent page (4.3) for the signed-in person.
 * An unknown client, a redirect address not registered exactly, a missing `state` or a response type other than
 * `code` answers "This link is not valid" and NEVER redirects (section 9, "A redirect sends a code elsewhere").
 */
export async function openConsent(db: Pick<pg.Pool, "query">, session: Session, query: Record<string, unknown>): Promise<{
  app: { id: string; name: string; maker: string };
  scopes: Array<{ scope: string; sentence: string }>;
  redirectHost: string;
  state: string;
  accessChoices: Array<"full" | "read_only">;
}> {
  const text = (k: string) => (typeof query[k] === "string" ? (query[k] as string) : "");
  if (text("response_type") !== "code") throw notValid("response_type must be code");
  if (text("state").trim() === "") throw notValid("state is required");
  const app = await getAppByClientId(db, text("client_id"));
  if (app === null || app.organisationId !== session.organisationId) throw notValid("unknown client");
  const redirectUri = text("redirect_uri");
  if (!redirectAllowed(app, await allowedRedirects(db, session.organisationId), redirectUri)) throw notValid("the redirect address is not registered exactly");
  const asked = text("scope").trim() === "" ? app.scopes : text("scope").trim().split(/\s+/);
  const outside = asked.filter((s) => !app.scopes.includes(s));
  if (outside.length > 0) throw notValid(`the app holds no ${outside.join(", ")}`);
  return {
    app: { id: app.id, name: app.name, maker: app.createdBy },
    scopes: asked.map((scope) => ({ scope, sentence: scopeSentence(scope) })),
    redirectHost: new URL(redirectUri).host,
    state: text("state"),
    accessChoices: app.builtin === null ? ["full"] : ["full", "read_only"],
  };
}
