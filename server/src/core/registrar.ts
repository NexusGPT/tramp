import { ROUTES, routeKey, toFastifyPath, V2 } from "@tramp/contracts";
import type { RouteSpec } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import type { Ports, RouteHandler, RouteRegistrar, ServerEnv } from "../ports/index.js";
import type { CoreDatabase } from "./database.js";

/**
 * The registrar each route file receives (`export default (r: RouteRegistrar) => void`). Shared by app.ts and by
 * any part that builds a test app (docs/CORE-SEAMS-V2.md "route files receive the database and a shared makeRegistrar").
 * - a version 1 key: the contract's zod schemas, the route-table config and its success status;
 * - a version 2 key (contracts/src/v2/route-table.ts): its success status (201 for a create), no schema yet (the table
 *   describes input and output in words). The core finds the route in the table by method and path (v2SpecOf), so
 *   its config keeps no operationId: that null is the version 2 mark of the event-log step;
 * - a key no table describes: served without a description, with a warning (contract.spec.ts goes red on it).
 */
export function makeRegistrar(app: FastifyInstance, file: string, deps: { env: ServerEnv; ports: Ports; db: CoreDatabase | null }): RouteRegistrar {
  const byKey = new Map<string, RouteSpec>(ROUTES.map((r) => [routeKey(r), r]));
  return {
    env: deps.env,
    ports: deps.ports,
    db: deps.db,
    serve(key: string, handler: RouteHandler) {
      const space = key.indexOf(" ");
      const method = key.slice(0, space);
      const path = key.slice(space + 1);
      const spec = byKey.get(key);
      if (!spec) {
        const v2 = V2.v2RouteOf(key);
        if (v2 === undefined) {
          app.log.warn({ key, file }, "route served without a description in contracts/src/routes.ts");
          app.route({ method, url: toFastifyPath(path), handler });
          return;
        }
        if (v2.file !== file) app.log.warn({ key, file, expected: v2.file }, "route served by another file than the version 2 route table names");
        app.route({
          method: v2.method,
          url: toFastifyPath(v2.path),
          config: { file },
          handler: async (request, reply) => {
            const result = await handler(request, reply);
            // the table's success status, unless the handler chose another one itself
            if (!reply.sent && reply.statusCode === 200) reply.code(v2.status);
            return result;
          },
        });
        return;
      }
      if (spec.file !== file) app.log.warn({ key, file, expected: spec.file }, "route served by another file than the route table names");
      app.route({
        method: spec.method,
        url: toFastifyPath(spec.path),
        config: { operationId: spec.operationId, auth: spec.auth, action: spec.action, file: spec.file },
        schema: {
          ...(spec.params ? { params: spec.params } : {}),
          ...(spec.query ? { querystring: spec.query } : {}),
          ...(spec.body ? { body: spec.body } : {}),
          response: { [spec.status]: spec.response },
        },
        handler: async (request, reply) => {
          const result = await handler(request, reply);
          if (!reply.sent) reply.code(spec.status);
          return result;
        },
      });
    },
  };
}
