import type { RouteRegistrar } from "../../../src/ports/index.js";

/** A stand-in route file of the cash part, for tests/core-seams/entity-rights.spec.ts only (never in src/routes). */
export default function routes(r: RouteRegistrar): void {
  r.serve("GET /v1/cash/accounts", async (request) => ({ area: "cash", entityId: (request.query as { entityId?: string }).entityId ?? null, items: [] }));
}
