import { serveCatalog } from "../areas/suppliers/http/catalog.js";
import { serveChanges } from "../areas/suppliers/http/changes.js";
import { serveContracts } from "../areas/suppliers/http/contracts.js";
import { serveDetails } from "../areas/suppliers/http/details.js";
import { serveSuppliers } from "../areas/suppliers/http/suppliers.js";
import { ensureSupplierRegistry } from "../areas/suppliers/registry.js";
import type { RouteRegistrar } from "../ports/index.js";

/**
 * Route file of lane svc-suppliers: every route of contracts/src/v2/route-table.ts whose file is "v2-suppliers"
 * (docs/spec/vendors.md section 6), 64 routes. Thin: each group lives in server/src/areas/suppliers/http/. The core
 * has already checked the session (or skipped it for the supplier form's open routes), the path ids' scope and the
 * route's right before a handler runs.
 *
 * Every key is named here word for word (server/tests/contract-route-files.spec.ts reads this file's text); a key served but not named, or named but not served, stops the start.
 */
const KEYS = [
  "DELETE /v1/contracts/{contractId}",
  "DELETE /v1/contracts/{contractId}/links",
  "DELETE /v1/supplier-fields/{fieldId}",
  "DELETE /v1/supplier-groups/{groupId}",
  "DELETE /v1/suppliers/{supplierId}",
  "DELETE /v1/suppliers/{supplierId}/contacts/{contactId}",
  "GET /v1/contracts",
  "GET /v1/contracts/{contractId}",
  "GET /v1/software-use",
  "GET /v1/supplier-categories",
  "GET /v1/supplier-changes",
  "GET /v1/supplier-changes/{changeId}",
  "GET /v1/supplier-duplicates",
  "GET /v1/supplier-fields",
  "GET /v1/supplier-form/{token}",
  "GET /v1/supplier-groups",
  "GET /v1/suppliers",
  "GET /v1/suppliers/template",
  "GET /v1/suppliers/{supplierId}",
  "GET /v1/suppliers/{supplierId}/bank-accounts",
  "GET /v1/suppliers/{supplierId}/contacts",
  "GET /v1/suppliers/{supplierId}/files",
  "GET /v1/suppliers/{supplierId}/owner-suggestions",
  "GET /v1/suppliers/{supplierId}/price-history",
  "PATCH /v1/contracts/{contractId}",
  "PATCH /v1/supplier-fields/{fieldId}",
  "PATCH /v1/supplier-groups/{groupId}",
  "PATCH /v1/suppliers/{supplierId}",
  "PATCH /v1/suppliers/{supplierId}/contacts/{contactId}",
  "POST /v1/contracts",
  "POST /v1/contracts/merge",
  "POST /v1/contracts/uploads",
  "POST /v1/contracts/uploads/done",
  "POST /v1/contracts/uploads/{uploadId}/files",
  "POST /v1/contracts/{contractId}/brief",
  "POST /v1/contracts/{contractId}/expansion",
  "POST /v1/contracts/{contractId}/links",
  "POST /v1/contracts/{contractId}/read",
  "POST /v1/contracts/{contractId}/renewal",
  "POST /v1/contracts/{contractId}/renewal-status",
  "POST /v1/supplier-categories",
  "POST /v1/supplier-changes/{changeId}/decision",
  "POST /v1/supplier-duplicates/{duplicateId}/ignore",
  "POST /v1/supplier-duplicates/{duplicateId}/merge",
  "POST /v1/supplier-fields",
  "POST /v1/supplier-form/{token}",
  "POST /v1/supplier-form/{token}/code",
  "POST /v1/supplier-groups",
  "POST /v1/suppliers",
  "POST /v1/suppliers/import",
  "POST /v1/suppliers/owners/bulk",
  "POST /v1/suppliers/sync",
  "POST /v1/suppliers/{supplierId}/bank-accounts",
  "POST /v1/suppliers/{supplierId}/bank-accounts/{accountId}/archive",
  "POST /v1/suppliers/{supplierId}/contacts",
  "POST /v1/suppliers/{supplierId}/files",
  "POST /v1/suppliers/{supplierId}/files/{fileId}/versions",
  "POST /v1/suppliers/{supplierId}/hold",
  "POST /v1/suppliers/{supplierId}/release",
  "POST /v1/suppliers/{supplierId}/requests",
  "POST /v1/suppliers/{supplierId}/requests/drafts",
  "POST /v1/suppliers/{supplierId}/tax-check",
  "PUT /v1/suppliers/{supplierId}/fields/{fieldId}",
  "PUT /v1/suppliers/{supplierId}/owners",
] as const;

export default function routes(r: RouteRegistrar): void {
  ensureSupplierRegistry();
  const named = new Set<string>(KEYS);
  const served = new Set<string>();
  const counted: RouteRegistrar = {
    env: r.env,
    ports: r.ports,
    db: r.db ?? null,
    serve: (key, handler) => {
      if (!named.has(key)) throw new Error(`server/src/routes/v2-suppliers.ts: ${key} is not one of its named keys`);
      served.add(key);
      r.serve(key, handler);
    },
  };
  serveSuppliers(counted);
  serveDetails(counted);
  serveChanges(counted);
  serveCatalog(counted);
  serveContracts(counted);
  const missing = KEYS.filter((k) => !served.has(k));
  if (missing.length > 0) throw new Error(`server/src/routes/v2-suppliers.ts: no handler for ${missing.join(", ")}`);
}
