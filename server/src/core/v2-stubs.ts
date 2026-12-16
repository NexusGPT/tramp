import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { V2, toOpenApiPath } from "@tramp/contracts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { ApiFailure } from "../ports/http.js";

/** server/src/routes/: a version 2 route file present here serves its own routes; absent, its routes are stubs. */
export const ROUTES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "routes");

/** The version 2 route a request was matched to (lane route files register without the table's config). */
export function v2SpecOf(request: FastifyRequest): V2.V2RouteSpec | undefined {
  const url = request.routeOptions.url;
  return url === undefined ? undefined : V2.v2RouteOf(`${request.method} ${toOpenApiPath(url)}`);
}

/**
 * Version 2 stubs: every route of contracts/src/v2/route-table.ts whose route file does not exist yet is served here
 * and answers 501 not_built, before any session check (a not-built route reveals nothing). The day the file lands,
 * its stubs go and the file serves every route the table gives it (contracts/tests/v2/served.spec.ts).
 */
export function addV2Stubs(app: FastifyInstance, routesDir: string): void {
  const present = new Set(V2.V2_ROUTE_FILES.filter((f) => existsSync(join(routesDir, `${f}.ts`))));
  for (const route of V2.V2_ROUTES) {
    if (present.has(route.file)) continue;
    app.route({
      method: route.method,
      url: route.path.replace(/\{([A-Za-z0-9_]+)\}/g, ":$1"),
      config: { operationId: route.operationId, auth: route.auth === "session" ? "session" : "open", action: null, file: route.file, notBuilt: true },
      handler: async () => {
        throw new ApiFailure("not_built", `${route.operationId} is not built yet (server/src/routes/${route.file}.ts)`);
      },
    });
  }
}
