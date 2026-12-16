import type { FastifyInstance, FastifyRequest } from "fastify";
import { ApiFailure } from "../ports/http.js";
import type { Ports, ServerEnv } from "../ports/index.js";
import { V2Failure, scopeResolverOf } from "../ports/v2/index.js";
import { loadSession, requireCallStatus, requireRight } from "./access.js";
import { callOf, routeConfigOf, setSession, startCall } from "./context.js";
import type { CoreDatabase } from "./database.js";
import { devScopeOf } from "./dev-scopes.js";
import { requireEntitiesWithRight } from "./entity-rights.js";
import { requireDatabase } from "./database.js";
import { addEventStep, isWrite } from "./event-step.js";
import { INPUT_ID_RULES, notFound, outsideRule, requireInputsInScope } from "./scope.js";
import { bearerToken, personOfToken } from "./session.js";
import { authenticateByToken, checkTokenCall } from "./token-auth.js";
import { addV2Stubs, ROUTES_DIR, v2SpecOf } from "./v2-stubs.js";

export { ROUTES_DIR } from "./v2-stubs.js";

/**
 * The four checks of every call, in this order:
 * 1. onRequest: a `session` route without a live session answers 401 signed_out (before the body is even read);
 *    a bearer value a registered token authenticator owns is proven by it instead (token-auth.ts).
 * 2. preHandler (inputs validated): a token's own check of the call first (token-auth.ts); then every record id the
 *    call names must be in scope, else 404 not_found with the body of a missing record; scope comes BEFORE the right,
 *    so a refusal never confirms that a record exists.
 * 3. preHandler: the route's action against RIGHTS (`can`), else 403.
 * 4. preSerialization: a successful write appends ONE event-log row (event-step.ts).
 */
export function addCoreHooks(app: FastifyInstance, deps: { env: ServerEnv; ports: Ports; db: CoreDatabase | null; routesDir?: string }): void {
  const { env, ports, db } = deps;

  // A version 2 refusal (needs_ai_key) travels through app.ts's handler as its version 1 carrier code (same status);
  // its own code is written back into the body here, so app.ts's error handler is never replaced.
  const v2Codes = new WeakMap<FastifyRequest, string>();
  app.addHook("onError", async (request, _reply, error) => {
    if (error instanceof V2Failure && error.v2Code !== error.code) v2Codes.set(request, error.v2Code);
  });
  app.addHook("onSend", async (request, _reply, payload) => {
    const code = v2Codes.get(request);
    if (code === undefined || typeof payload !== "string") return payload;
    const body = JSON.parse(payload) as { error?: { code?: string } };
    if (body.error) body.error.code = code;
    return JSON.stringify(body);
  });
  addV2Stubs(app, deps.routesDir ?? ROUTES_DIR);

  app.addHook("onRequest", async (request) => {
    startCall(request, { ctx: { session: null, ports, env }, db, status: null, eventSettled: false });
    if ((request.routeOptions.config as { notBuilt?: boolean }).notBuilt === true) {
      throw new ApiFailure("not_built", `${routeConfigOf(request).operationId ?? "this route"} is not built yet`);
    }
    if (request.is404 || routeConfigOf(request).auth === "open") return;
    // A version 2 route that is not a session route checks its own token in its handler (portal, scim, pending, open);
    // a dev_token route too, unless a registered token authenticator owns the bearer value (then the core proves it).
    const v2 = v2SpecOf(request);
    const devRoute = v2?.auth === "dev_token";
    if (v2 !== undefined && v2.auth !== "session" && !devRoute) return;
    if (await authenticateByToken(request, { db, clock: ports.clock })) return;
    if (devRoute) return;
    const token = bearerToken(request.headers.authorization);
    if (token === null) throw new ApiFailure("signed_out", "no session: send Authorization: Bearer <token>");
    const database = requireDatabase(db);
    const personId = await personOfToken(database, token, ports.clock);
    const loaded = personId === null ? null : await loadSession(database, personId);
    if (loaded === null) throw new ApiFailure("signed_out", "the session is unknown, expired, or its person was removed");
    setSession(request, loaded.session, loaded.status);
  });

  app.addHook("preHandler", async (request) => {
    const config = routeConfigOf(request);
    const state = callOf(request);
    if (request.is404 || config.auth === "open" || !state) return;
    const v2 = v2SpecOf(request);
    const devRoute = v2?.auth === "dev_token";
    if (v2 !== undefined && v2.auth !== "session" && !devRoute) return;
    const session = state.ctx.session;
    if (devRoute && session === null) return; // no authenticator owned the value: the handler checks its own token
    if (session === null || state.status === null) throw new ApiFailure("signed_out", "this call needs a session");
    // The token's own check FIRST: a token that may not make this call learns nothing about the records it names.
    checkTokenCall(request, { operationId: v2?.operationId ?? config.operationId, scope: devScopeOf(v2), write: isWrite(request.method) });
    const pathIds = Object.entries((request.params ?? {}) as Record<string, unknown>);
    const byResolver = new Set(v2 === undefined ? [] : pathIds.filter(([n, v]) => typeof v === "string" && outsideRule(n, v)).map(([n, v]) => `${n}:${String(v)}`));
    await requireInputsInScope(requireDatabase(db), session, [request.params, request.query, request.body], byResolver);
    if (v2 !== undefined) {
      // Each path id of a version 2 record is asked of the resolver of its name and id prefix; with none it is refused (fail closed).
      for (const [name, value] of pathIds) {
        if (!name.endsWith("Id") || typeof value !== "string" || (name in INPUT_ID_RULES && !byResolver.has(`${name}:${value}`))) continue;
        const resolver = scopeResolverOf(name, value);
        if (resolver === undefined) {
          request.log.error({ operationId: v2.operationId, param: name }, "no scope resolver registered for this path id and prefix (server/src/ports/v2 registerScopeResolver)");
          throw notFound();
        }
        if (!(await resolver({ id: value, session, db: requireDatabase(db) }))) throw notFound();
      }
      // The status rule runs on EVERY session call; the role check only where the route names an action.
      if (v2.action !== null) requireRight(session, state.status, v2.action, { write: isWrite(request.method), operationId: v2.operationId });
      if (v2.action !== null) requireEntitiesWithRight(session, state.status, v2.action, [request.params, request.query, request.body]);
      else requireCallStatus(session, state.status, { write: isWrite(request.method), operationId: v2.operationId });
      return;
    }
    if (config.action !== null) requireRight(session, state.status, config.action, { write: isWrite(request.method), operationId: config.operationId });
    if (config.action !== null) requireEntitiesWithRight(session, state.status, config.action, [request.params, request.query, request.body]);
    else requireCallStatus(session, state.status, { write: isWrite(request.method), operationId: config.operationId });
  });

  addEventStep(app, { ports, db });

  app.addHook("onClose", async () => {
    await db?.close();
  });
}
