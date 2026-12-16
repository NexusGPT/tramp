import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { registerEntitiesArea } from "../areas/entities/area.js";
import { listCountryRules } from "../areas/entities/country/list-country-rules.js";
import { putCountryRules } from "../areas/entities/country/put-country-rules.js";
import { deleteEntity } from "../areas/entities/entities/delete-entity.js";
import { getEntity } from "../areas/entities/entities/get-entity.js";
import { listEntities } from "../areas/entities/entities/list-entities.js";
import { moveBankAccount } from "../areas/entities/entities/move-bank-account.js";
import { setPayingAccounts } from "../areas/entities/entities/set-paying-accounts.js";
import { updateEntity } from "../areas/entities/entities/update-entity.js";
import { convertAmount } from "../areas/entities/fx/convert-amount.js";
import { listFxRates } from "../areas/entities/fx/list-fx-rates.js";
import { confirmEntityImport } from "../areas/entities/imports/confirm-entity-import.js";
import { getEntityImport } from "../areas/entities/imports/get-entity-import.js";
import { startEntityImport } from "../areas/entities/imports/start-entity-import.js";
import { updateEntityImport } from "../areas/entities/imports/update-entity-import.js";
import { paramOf } from "../areas/entities/input.js";
import { listIntercompany } from "../areas/entities/intercompany/list-intercompany.js";
import { addSupplierIdentity } from "../areas/entities/suppliers/add-supplier-identity.js";
import { listSupplierIdentities } from "../areas/entities/suppliers/list-supplier-identities.js";
import { updateSupplierIdentity } from "../areas/entities/suppliers/update-supplier-identity.js";
import { correctVatCheck } from "../areas/entities/vat/correct-vat-check.js";
import { runVatCheck } from "../areas/entities/vat/run-vat-check.js";

/**
 * Lane svc-entities: the 20 version 2 requests of multi-entity.md section 6 (file v2-entities of the route table).
 * Thin: server-core has checked the session, the scope of every {…Id} (entityId, documentId and supplierId by the
 * core's rules; importId, identityId and vatCheckId by areas/entities/scope.ts) and the route's right; each use case
 * parses its input at the boundary and filters every read on the caller's organisation and entities.
 */
export default function routes(r: RouteRegistrar): void {
  registerEntitiesArea({ env: r.env, ports: r.ports, db: r.db });
  r.serve("GET /v1/entities", async (q) => listEntities(ctxOf(q), q.query));
  r.serve("GET /v1/entities/{entityId}", async (q) => getEntity(ctxOf(q), paramOf(q, "entityId")));
  r.serve("PATCH /v1/entities/{entityId}", async (q) => updateEntity(ctxOf(q), paramOf(q, "entityId"), q.body));
  r.serve("DELETE /v1/entities/{entityId}", async (q) => deleteEntity(ctxOf(q), paramOf(q, "entityId"), q.body));
  r.serve("POST /v1/entities/{entityId}/bank-accounts/{iban}/move", async (q) => moveBankAccount(ctxOf(q), paramOf(q, "entityId"), paramOf(q, "iban"), q.body));
  r.serve("PUT /v1/entities/{entityId}/paying-accounts", async (q) => setPayingAccounts(ctxOf(q), paramOf(q, "entityId"), q.body));
  r.serve("POST /v1/entity-imports", async (q, reply) => {
    const started = await startEntityImport(ctxOf(q), q.body);
    reply.code(201);
    return started;
  });
  r.serve("GET /v1/entity-imports/{importId}", async (q) => getEntityImport(ctxOf(q), paramOf(q, "importId")));
  r.serve("PATCH /v1/entity-imports/{importId}", async (q) => updateEntityImport(ctxOf(q), paramOf(q, "importId"), q.body));
  r.serve("POST /v1/entity-imports/{importId}/confirm", async (q) => confirmEntityImport(ctxOf(q), paramOf(q, "importId")));
  r.serve("GET /v1/intercompany", async (q) => listIntercompany(ctxOf(q), q.query));
  r.serve("GET /v1/fx-rates", async (q) => listFxRates(ctxOf(q), q.query));
  r.serve("GET /v1/fx-rates/convert", async (q) => convertAmount(ctxOf(q), q.query));
  r.serve("GET /v1/suppliers/{supplierId}/identities", async (q) => listSupplierIdentities(ctxOf(q), paramOf(q, "supplierId")));
  r.serve("POST /v1/suppliers/{supplierId}/identities", async (q, reply) => {
    const added = await addSupplierIdentity(ctxOf(q), paramOf(q, "supplierId"), q.body);
    reply.code(201);
    return added;
  });
  r.serve("PATCH /v1/supplier-identities/{identityId}", async (q) => updateSupplierIdentity(ctxOf(q), paramOf(q, "identityId"), q.body));
  r.serve("GET /v1/country-rules", async (q) => listCountryRules(ctxOf(q)));
  r.serve("PUT /v1/country-rules/{country}", async (q) => putCountryRules(ctxOf(q), paramOf(q, "country"), q.body));
  r.serve("POST /v1/documents/{documentId}/vat-check", async (q) => runVatCheck(ctxOf(q), paramOf(q, "documentId")));
  r.serve("PATCH /v1/vat-checks/{vatCheckId}", async (q) => correctVatCheck(ctxOf(q), paramOf(q, "vatCheckId"), q.body));
}
