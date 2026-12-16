import { buildOpenApi, CONTRACT_VERSION } from "@tramp/contracts";
import type { RouteRegistrar } from "../ports/index.js";

/** GET /openapi.json (open): the interface description, generated from contracts/src/routes.ts at each call. */
export default function routes(r: RouteRegistrar): void {
  r.serve("GET /openapi.json", async () => buildOpenApi(CONTRACT_VERSION));
}
