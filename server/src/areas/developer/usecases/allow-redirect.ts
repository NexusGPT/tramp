import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { addAllowedRedirect } from "../adapters/redirect-allowlist-store.js";
import { redirectProblem } from "../domain/redirect.js";

export const AllowRedirectBody = z.object({ uri: z.string().min(1).max(2000) }).strict();

/**
 * POST /v1/developer/redirects (allowRedirect, DEV-32): an admin allowlists one exact redirect address of a custom MCP
 * client or gateway (https, or http only for localhost and 127.0.0.1). The answer carries the organisation id, so the
 * core writes the change to the event log (ruling 5.12).
 */
export async function allowRedirect(ctx: UseCaseContext, uri: string): Promise<{ id: string; allowedRedirectUris: string[] }> {
  const why = redirectProblem(uri);
  if (why !== null) throw new ApiFailure("invalid", "not a redirect address tramp accepts", { fields: [{ path: "/uri", problem: why }] });
  const session = sessionOf(ctx);
  return { id: session.organisationId, allowedRedirectUris: await addAllowedRedirect(dbOf(ctx).pool, session.organisationId, uri) };
}
