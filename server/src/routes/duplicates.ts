import { DuplicatesApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { decideDuplicate } from "../usecases/decide-duplicate.js";
import { listDuplicates } from "../usecases/list-duplicates.js";

/**
 * Paid twice (lane api-duplicates). The registrar has validated each input against the contract and server-core
 * has proven every id in scope and the right; the handlers parse with the shared schemas (never a cast) and call
 * the use case.
 */
export default function routes(r: RouteRegistrar): void {
  r.serve("GET /v1/duplicates", async (request) =>
    listDuplicates(ctxOf(request), { params: undefined, query: DuplicatesApi.ListDuplicatesQuery.parse(request.query), body: undefined }),
  );
  r.serve("POST /v1/duplicates/{duplicateId}/decision", async (request) =>
    decideDuplicate(ctxOf(request), {
      params: DuplicatesApi.DuplicateParams.parse(request.params),
      query: undefined,
      body: DuplicatesApi.DecideDuplicateBody.parse(request.body),
    }),
  );
}
