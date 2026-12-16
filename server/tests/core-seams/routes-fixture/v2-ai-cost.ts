import type { RouteRegistrar } from "../../../src/ports/index.js";

/** A stand-in route file of the ai-cost part, for the tests of tests/core-seams only (never in src/routes). */
export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/ai-cost/imports", async () => ({ area: "ai-cost", started: true }));
  r.serve("DELETE /v1/ai-cost/limits/{limitId}", async () => ({ area: "ai-cost" }));
  r.serve("POST /v1/ai-cost/charges/{reconciliationId}/decision", async () => ({ area: "ai-cost" }));
}
