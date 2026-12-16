import type { RouteRegistrar } from "../../../src/ports/index.js";

/** A stand-in route file of the ai-helpers part, for tests/core-seams/core-calls.spec.ts only (never in src/routes). */
export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/ask/cards/{cardId}/run", async (request) => ({ area: "ai-helpers", cardId: (request.params as { cardId: string }).cardId }));
}
