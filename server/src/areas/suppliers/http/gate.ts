import type { FastifyRequest } from "fastify";
import { ctxOf, dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { RouteHandler } from "../../../ports/index.js";
import type { Deps, OpenDeps } from "../usecases/deps.js";

/** The use-case inputs of a session route, from the core's call state (session checked, scope and right passed). */
export function depsOf(request: FastifyRequest): Deps {
  const ctx = ctxOf(request);
  return { db: dbOf(ctx), session: sessionOf(ctx), ports: ctx.ports, env: ctx.env };
}

/** The use-case inputs of an open route (the supplier form): no session. */
export function openDepsOf(request: FastifyRequest): OpenDeps {
  const ctx = ctxOf(request);
  return { db: dbOf(ctx), ports: ctx.ports, env: ctx.env };
}

/** One path parameter as text (the contract's path ids are strings; a missing one is a wiring error). */
export function param(request: FastifyRequest, name: string): string {
  const v = (request.params as Record<string, unknown> | undefined)?.[name];
  if (typeof v !== "string") throw new ApiFailure("invalid", `the path needs {${name}}`);
  return v;
}

/** Sets the success status of a version 2 route the registrar does not describe (201 for a create). */
export function withStatus(status: 200 | 201, handler: RouteHandler): RouteHandler {
  return async (request, reply) => {
    const result = await handler(request, reply);
    if (!reply.sent) reply.code(status);
    return result;
  };
}

/**
 * A route this part serves but cannot build yet, with the missing piece named (lead's rule: 501 not_built naming
 * what is missing, never an empty list, a 404 or a 409 that hides the gap).
 */
export function notBuiltBecause(operationId: string, why: string): RouteHandler {
  return async () => {
    throw new ApiFailure("not_built", `${operationId}: ${why}`);
  };
}
