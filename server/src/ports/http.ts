import type { ErrorCode } from "@tramp/contracts";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Ports } from "./connectors.js";
import type { ServerEnv } from "./env.js";
import type { CoreDatabase } from "../core/database.js";

/**
 * How a route file serves its routes. Each file in server/src/routes/ default-exports
 * `(r: RouteRegistrar) => void` and calls `r.serve("METHOD /path", handler)` once per route of the table
 * (contracts/src/routes.ts) whose `file` names it. The path is written in OpenAPI form: /v1/bills/{billId}.
 * The registrar attaches the contract's schemas; a key the table does not describe is still served, without
 * a schema, and server/tests/contract.spec.ts goes red on it.
 */
export type RouteHandler = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export interface RouteRegistrar {
  serve(key: string, handler: RouteHandler): void;
  /** The service's settings and connector ports, for the handlers of this file. */
  readonly env: ServerEnv;
  readonly ports: Ports;
  /** The service's database ({ pool, orm }), null without one; optional so a hand-made registrar still is one. */
  readonly db?: CoreDatabase | null;
}

export type RouteModule = (r: RouteRegistrar) => void;

/** A use case refuses with one of the contract's codes; app.ts turns it into the ApiError body and status. */
export class ApiFailure extends Error {
  readonly code: ErrorCode;
  readonly fields: Array<{ path: string; problem: string }> | undefined;
  readonly retryAfterSeconds: number | undefined;
  constructor(code: ErrorCode, message: string, extra?: { fields?: Array<{ path: string; problem: string }>; retryAfterSeconds?: number }) {
    super(message);
    this.name = "ApiFailure";
    this.code = code;
    this.fields = extra?.fields;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
  }
}

/** The wave-0 stub handler: 501 not_built. Every stub route answers it until its lane replaces it. */
export function notBuilt(operation: string): RouteHandler {
  return async () => {
    throw new ApiFailure("not_built", `${operation} is not built yet`);
  };
}

/** The wave-0 stub body of a use case or a connector method: 501 not_built. */
export function notBuiltYet(what: string): never {
  throw new ApiFailure("not_built", `${what} is not built yet`);
}
