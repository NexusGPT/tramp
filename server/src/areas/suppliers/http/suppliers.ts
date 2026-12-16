import type { RouteRegistrar } from "../../../ports/index.js";
import { bulkSetOwners } from "../usecases/bulk-set-owners.js";
import { createSupplier } from "../usecases/create-supplier.js";
import { deleteSupplier } from "../usecases/delete-supplier.js";
import { editSupplier } from "../usecases/edit-supplier.js";
import { getSupplier } from "../usecases/get-supplier.js";
import { holdSupplier } from "../usecases/hold-supplier.js";
import { importSuppliers } from "../usecases/import-suppliers.js";
import { listSuppliers } from "../usecases/list-suppliers.js";
import { releaseSupplier } from "../usecases/release-supplier.js";
import { setSupplierOwners } from "../usecases/set-supplier-owners.js";
import { suggestOwners } from "../usecases/suggest-owners.js";
import { supplierPriceHistory } from "../usecases/supplier-price-history.js";
import { supplierTemplate } from "../usecases/supplier-template.js";
import { depsOf, notBuiltBecause, param, withStatus } from "./gate.js";

/** vendors.md section 6, the routes on the supplier record itself (SUP-01 to SUP-19, SUP-32). Thin: one use case each. */
export function serveSuppliers(r: RouteRegistrar): void {
  const sid = (req: Parameters<typeof param>[0]) => param(req, "supplierId");
  r.serve("GET /v1/suppliers", async (req) => listSuppliers(depsOf(req), req.query));
  r.serve("POST /v1/suppliers", withStatus(201, async (req) => createSupplier(depsOf(req), req.body)));
  r.serve("POST /v1/suppliers/import", withStatus(201, async (req) => importSuppliers(depsOf(req), req.body)));
  r.serve("GET /v1/suppliers/template", async (req) => supplierTemplate(depsOf(req), req.query));
  r.serve("POST /v1/suppliers/owners/bulk", async (req) => bulkSetOwners(depsOf(req), req.body));
  r.serve(
    "POST /v1/suppliers/sync",
    notBuiltBecause("syncSuppliers", "reading suppliers from the accounting software needs svc-sync's accounting connection (accounting-sync.md, the `accounting` connection kind of docs/CORE-SEAMS-V2.md)"),
  );
  r.serve("GET /v1/suppliers/{supplierId}", async (req) => getSupplier(depsOf(req), sid(req)));
  r.serve("PATCH /v1/suppliers/{supplierId}", async (req) => editSupplier(depsOf(req), sid(req), req.body));
  r.serve("DELETE /v1/suppliers/{supplierId}", async (req) => deleteSupplier(depsOf(req), sid(req)));
  r.serve("POST /v1/suppliers/{supplierId}/hold", async (req) => holdSupplier(depsOf(req), sid(req), req.body));
  r.serve("POST /v1/suppliers/{supplierId}/release", async (req) => releaseSupplier(depsOf(req), sid(req), req.body));
  r.serve(
    "POST /v1/suppliers/{supplierId}/tax-check",
    notBuiltBecause("checkSupplierVat", "a VAT check needs a VIES port: no connector to the EU VAT check exists in server/src/ports yet"),
  );
  r.serve("GET /v1/suppliers/{supplierId}/owner-suggestions", async (req) => suggestOwners(depsOf(req), sid(req)));
  r.serve("PUT /v1/suppliers/{supplierId}/owners", async (req) => setSupplierOwners(depsOf(req), sid(req), req.body));
  r.serve("GET /v1/suppliers/{supplierId}/price-history", async (req) => supplierPriceHistory(depsOf(req), sid(req), req.query));
}
