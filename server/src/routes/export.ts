import { ExportApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { exportMonth } from "../usecases/export-month.js";

/** Lane api-export: the month download of one entity (the accountant, the Group screen). Thin: input → use case. */
export default function routes(r: RouteRegistrar): void {
  r.serve("GET /v1/entities/{entityId}/exports/{month}", async (request) =>
    // the registrar already validated the params against the contract; parsing again gives the type without a cast
    exportMonth(ctxOf(request), { params: ExportApi.ExportParams.parse(request.params), query: undefined, body: undefined }),
  );
}
