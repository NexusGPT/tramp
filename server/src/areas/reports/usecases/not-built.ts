import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { requireStore } from "../db.js";
import type { ReportStore } from "../db.js";
import { callOf } from "./context.js";

/**
 * The requests of this part whose use case is not built in this round (P2 and P3 rows; handoff "Not built"). Each
 * first names its missing store (501 naming the store while its table is missing), then says which use case is
 * missing: never an empty list or a 404 that hides the gap (the lead's rule for area services, 15 Dec 2026).
 */
export function notBuiltHere(operationId: string, row: string, store: ReportStore | null, why = ""): (ctx: UseCaseContext) => Promise<never> {
  return async (ctx) => {
    if (store !== null) await requireStore(callOf(ctx).pool, store);
    throw new ApiFailure("not_built", `${operationId} (${row}) is not built yet by svc-reports${why === "" ? "" : `: ${why}`}`);
  };
}
