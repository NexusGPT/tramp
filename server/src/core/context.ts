import { Action } from "@tramp/contracts";
import type { PersonStatus } from "@tramp/contracts";
import type { FastifyRequest } from "fastify";
import type { Session, UseCaseContext } from "../ports/context.js";
import { ApiFailure } from "../ports/http.js";
import type { CoreDatabase } from "./database.js";
import { requireDatabase } from "./database.js";

/** What app.ts's registrar puts in each described route's config (contracts/src/routes.ts). */
export interface CoreRouteConfig {
  operationId: string | null;
  /** "session" also for a served route the table does not describe: an undescribed route fails closed. */
  auth: "session" | "open";
  action: Action | null;
}

export function routeConfigOf(request: FastifyRequest): CoreRouteConfig {
  const config = request.routeOptions.config as Partial<Record<"operationId" | "auth" | "action", unknown>>;
  const action = Action.safeParse(config.action);
  return {
    operationId: typeof config.operationId === "string" ? config.operationId : null,
    auth: config.auth === "open" ? "open" : "session",
    action: action.success ? action.data : null,
  };
}

/** One call's state, kept beside the request object (never on a module global: a process may hold several apps). */
export interface CallState {
  ctx: UseCaseContext;
  db: CoreDatabase | null;
  status: PersonStatus | null;
  /** The event-log step ran for this write (row written, or its skip logged). */
  eventSettled: boolean;
}

const calls = new WeakMap<FastifyRequest, CallState>();
const databases = new WeakMap<UseCaseContext, CoreDatabase | null>();

export function startCall(request: FastifyRequest, state: CallState): void {
  calls.set(request, state);
  databases.set(state.ctx, state.db);
}

export function callOf(request: FastifyRequest): CallState | undefined {
  return calls.get(request);
}

export function setSession(request: FastifyRequest, session: Session, status: PersonStatus): void {
  const state = calls.get(request);
  if (!state) throw new ApiFailure("internal", "server-core: no call state for this request");
  state.ctx.session = session;
  state.status = status;
}

/**
 * THE helper a route file uses to call its use case: `getMovement(ctxOf(request), …)`. Its `session` is the
 * checked session (null only on an open route); `session.entityIds` is the scope every query filters on.
 */
export function ctxOf(request: FastifyRequest): UseCaseContext {
  const state = calls.get(request);
  if (!state) throw new ApiFailure("internal", "server-core did not see this request (ctxOf outside a served route)");
  return state.ctx;
}

/** The database of a use case's context (the service's one pool). Throws 500 when the copy has none. */
export function dbOf(ctx: UseCaseContext): CoreDatabase {
  const db = databases.get(ctx);
  if (db === undefined) throw new ApiFailure("internal", "dbOf: this context was not built by ctxOf");
  return requireDatabase(db);
}

/** The session of a route that requires one (a use case of an open route gets null from ctx.session). */
export function sessionOf(ctx: UseCaseContext): Session {
  if (ctx.session === null) throw new ApiFailure("signed_out", "this call needs a session");
  return ctx.session;
}
