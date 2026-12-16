import type { FastifyReply, FastifyRequest } from "fastify";
import { ctxOf, dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { RouteHandler } from "../../../ports/index.js";
import { tableExists } from "../adapters/auth-code-store.js";

/**
 * Lead's rule (15 Dec) for a served route whose store has no table yet: answer 501 not_built NAMING the missing store,
 * never an empty list, a 404 or a 409 that hides the gap. `whenTables` checks the tables at each call, so the day the
 * contract-fix migration lands them the route works with no change here.
 */
export function whenTables(tables: readonly string[], handler: RouteHandler): RouteHandler {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const pool = dbOf(ctxOf(request)).pool;
    const missing: string[] = [];
    for (const t of tables) if (!(await tableExists(pool, t))) missing.push(t);
    if (missing.length > 0) throw new ApiFailure("not_built", `needs the ${missing.join(", ")} store (no table yet; contract-fix-v2 adds it)`);
    return handler(request, reply);
  };
}

/** A route this part serves but cannot build yet, with the reason named (a store, a setting or a core seam). */
export function notBuiltBecause(operationId: string, why: string): RouteHandler {
  return async () => {
    throw new ApiFailure("not_built", `${operationId}: ${why}`);
  };
}

/** Sets the success status of a version 2 route the registrar does not describe (201 for a create). */
export function withStatus(status: 200 | 201, handler: RouteHandler): RouteHandler {
  return async (request, reply) => {
    const result = await handler(request, reply);
    if (!reply.sent) reply.code(status);
    return result;
  };
}
