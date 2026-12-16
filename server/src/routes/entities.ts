import { EntitiesApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { getTodo } from "../usecases/list-todo.js";
import { getEntitySummary } from "../usecases/summarise-entity.js";
import { getGroup } from "../usecases/summarise-group.js";

/**
 * Lane api-entities: To do, one entity's summary, the group summary. Thin: the registrar has validated params and
 * query against the contract, server-core has checked the session, the scope of every id and the `read` right.
 * The inputs are read through the contract's own schemas (no cast); an input it refuses never gets here.
 */
export default function routes(r: RouteRegistrar): void {
  r.serve("GET /v1/todo", async (request) =>
    getTodo(ctxOf(request), { params: undefined, query: EntitiesApi.TodoQuery.parse(request.query), body: undefined }),
  );
  r.serve("GET /v1/entities/{entityId}/summary", async (request) =>
    getEntitySummary(ctxOf(request), {
      params: EntitiesApi.EntityParams.parse(request.params),
      query: EntitiesApi.MonthQuery.parse(request.query),
      body: undefined,
    }),
  );
  r.serve("GET /v1/group", async (request) =>
    getGroup(ctxOf(request), { params: undefined, query: EntitiesApi.MonthQuery.parse(request.query), body: undefined }),
  );
}
