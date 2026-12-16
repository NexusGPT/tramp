import { OrganisationApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { addEntity } from "../usecases/add-entity.js";
import { createOrganisation } from "../usecases/create-organisation.js";
import { updateOrganisation } from "../usecases/update-organisation.js";

/**
 * The organisation routes of contracts/src/routes.ts (file "organisation"). Thin: the registrar has validated the
 * body and sets the table's success status; server-core has checked the session, scope and right. Each handler
 * reads its body through the contract's own schema (never a cast) and calls its use case.
 */
export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/organisation", async (request) =>
    createOrganisation(ctxOf(request), { params: undefined, query: undefined, body: OrganisationApi.CreateOrganisationBody.parse(request.body) }),
  );
  r.serve("PATCH /v1/organisation", async (request) =>
    updateOrganisation(ctxOf(request), { params: undefined, query: undefined, body: OrganisationApi.UpdateOrganisationBody.parse(request.body) }),
  );
  r.serve("POST /v1/organisation/entities", async (request) =>
    addEntity(ctxOf(request), { params: undefined, query: undefined, body: OrganisationApi.AddEntityBody.parse(request.body) }),
  );
}
