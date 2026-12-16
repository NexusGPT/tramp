import type { FastifyInstance } from "fastify";
import type { Ports, ServerEnv } from "../ports/index.js";
import { openDatabase, type CoreDatabase } from "./database.js";
import { addCoreHooks } from "./hooks.js";

/**
 * server-core: the checks every call of tramp passes (docs/CONTRACT.md "## Organisation model", "## Errors").
 * app.ts calls registerCore once, before the route files load. It opens the database through databaseConfig(env)
 * (nothing connects until the first query: the service boots without a database) and adds the hooks of hooks.ts:
 * 401 signed_out without a live session · 404 not_found for any record id outside the caller's scope ·
 * 403 not_allowed against RIGHTS · one event-log row per successful write.
 *
 * What a route file and its use case take from here:
 *   ctxOf(request)        the UseCaseContext; ctx.session.entityIds is the scope every query filters on
 *   dbOf(ctx)             the service's database ({ pool, orm }); withTransaction(db, work) for one transaction
 *   notFound()            the ONE not_found failure (same body for missing and out of scope)
 *   requireEntityInScope  for an entity id a use case reads from somewhere else than its inputs
 *   newId(store)          a new id with the store's prefix
 *   openSessionFor / endSession   open and end a session (api-auth, api-organisation sign-up, the seed's session)
 *   appendEvent           the event-log row of a scheduled run (jobs: action `job.<name>`, person null)
 *   connectionDirectoryOf the platform link of each mailbox and bank account, from the connection rows
 */
export async function registerCore(app: FastifyInstance, deps: { env: ServerEnv; ports: Ports; routesDir?: string }): Promise<CoreDatabase | null> {
  const db = openDatabase(deps.env, (message, err) => app.log.error({ err }, message));
  addCoreHooks(app, { env: deps.env, ports: deps.ports, db, routesDir: deps.routesDir });
  return db;
}

export { accessOf, loadSession } from "./access.js";
export { connectionDirectoryOf } from "./connections.js";
export { ctxOf, dbOf, sessionOf } from "./context.js";
export type { CoreDatabase } from "./database.js";
export { openDatabase, withTransaction } from "./database.js";
export { appendEvent, WRITE_RECORDS } from "./event-log.js";
export { newId } from "./ids.js";
export { makeRegistrar } from "./registrar.js";
export { rawBodyOf } from "./parsers.js";
export { INPUT_ID_RULES, NOT_FOUND_MESSAGE, notFound, requireEntityInScope } from "./scope.js";
export { endSession, openSessionFor, SESSION_DAYS } from "./session.js";
