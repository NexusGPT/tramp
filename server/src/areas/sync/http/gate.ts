import type { FastifyRequest } from "fastify";
import { ctxOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { RouteHandler } from "../../../ports/index.js";

/** Sets the success status of a version 2 route the registrar does not describe (201 for a create). */
export function withStatus(status: 200 | 201, handler: RouteHandler): RouteHandler {
  return async (request, reply) => {
    const result = await handler(request, reply);
    if (!reply.sent) reply.code(status);
    return result;
  };
}

/** The id of a path parameter (the core has checked its scope through this part's resolver). */
export function param(request: FastifyRequest, name: string): string {
  return String((request.params as Record<string, unknown>)[name]);
}

/**
 * A route of the accounting interface for programs (dev_token, SYNC-28 to SYNC-32). The core proves the bearer value
 * with the developer area's token authenticator and hands the token's session (its organisation, entities and scope
 * already checked). No session means no authenticator owned the value: 401 signed_out, before anything is read.
 */
export function devTokenRoute(handler: RouteHandler): RouteHandler {
  return async (request, reply) => {
    if (ctxOf(request).session === null) throw new ApiFailure("signed_out", "this request needs a developer token: Authorization: Bearer <token>");
    return handler(request, reply);
  };
}
