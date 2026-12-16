import type { RouteRegistrar } from "../../../src/ports/index.js";

/** A stand-in route file of the expenses part, for tests/core-seams/core-calls.spec.ts only (never in src/routes). */
export default function routes(r: RouteRegistrar): void {
  r.serve("PATCH /v1/cards/{cardId}", async (request) => ({ area: "expenses", id: (request.params as { cardId: string }).cardId }));
  // the developer interface of the expenses part (EXP-51), for tests/core-seams/dev-scopes.spec.ts
  r.serve("GET /dev/v1/expenses", async () => ({ items: [] }));
  r.serve("POST /dev/v1/receipts", async () => ({ id: "doc_cs00000001" }));
  r.serve("DELETE /dev/v1/receipt-opt-outs", async () => ({ id: "mbo_cs00000001" }));
}
