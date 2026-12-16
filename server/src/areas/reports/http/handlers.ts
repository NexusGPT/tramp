import type { FastifyReply, FastifyRequest } from "fastify";
import { ctxOf } from "../../../core/index.js";
import type { RouteHandler, UseCaseContext } from "../../../ports/index.js";

/** A path parameter as a string (the core already checked its scope for an `…Id`). */
export function param(request: FastifyRequest, name: string): string {
  const v = (request.params as Record<string, unknown> | undefined)?.[name];
  return typeof v === "string" ? v : "";
}

/** A thin handler: the use case gets the context and the request; a 201 route sets its status. */
export function handle(work: (ctx: UseCaseContext, request: FastifyRequest) => Promise<unknown> | unknown, status = 200): RouteHandler {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const result = await work(ctxOf(request), request);
    reply.code(status);
    return result;
  };
}
