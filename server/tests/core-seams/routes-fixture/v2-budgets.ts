import type { RouteRegistrar } from "../../../src/ports/index.js";

/** A stand-in route file of the budgets part, for the tests of tests/core-seams only (never in src/routes). */
export default function routes(r: RouteRegistrar): void {
  r.serve("GET /v1/limits/{limitId}", async () => ({ area: "budgets" }));
}
