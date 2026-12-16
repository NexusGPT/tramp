import type { RouteRegistrar } from "../../../ports/index.js";
import { answerSupplierForm } from "../usecases/answer-supplier-form.js";
import { decideSupplierChange } from "../usecases/decide-supplier-change.js";
import { draftSupplierRequest } from "../usecases/draft-supplier-request.js";
import { getSupplierChange } from "../usecases/get-supplier-change.js";
import { ignoreSupplierDuplicate } from "../usecases/ignore-supplier-duplicate.js";
import { listSupplierChanges } from "../usecases/list-supplier-changes.js";
import { listSupplierDuplicates } from "../usecases/list-supplier-duplicates.js";
import { mergeSuppliers } from "../usecases/merge-suppliers.js";
import { openSupplierForm } from "../usecases/open-supplier-form.js";
import { sendSupplierRequest } from "../usecases/send-supplier-request.js";
import { supplierFormCode } from "../usecases/supplier-form-code.js";
import { depsOf, openDepsOf, param } from "./gate.js";

/**
 * vendors.md section 6: supplier changes (SUP-30), duplicates (SUP-21), requests (SUP-24) and the supplier form's
 * three OPEN routes (SUP-25 to SUP-28), which carry the link token instead of a session.
 */
export function serveChanges(r: RouteRegistrar): void {
  r.serve("GET /v1/supplier-changes", async (req) => listSupplierChanges(depsOf(req), req.query));
  r.serve("GET /v1/supplier-changes/{changeId}", async (req) => getSupplierChange(depsOf(req), param(req, "changeId")));
  r.serve("POST /v1/supplier-changes/{changeId}/decision", async (req) => decideSupplierChange(depsOf(req), param(req, "changeId"), req.body));
  r.serve("GET /v1/supplier-duplicates", async (req) => listSupplierDuplicates(depsOf(req), req.query));
  r.serve("POST /v1/supplier-duplicates/{duplicateId}/ignore", async (req) => ignoreSupplierDuplicate(depsOf(req), param(req, "duplicateId")));
  r.serve("POST /v1/supplier-duplicates/{duplicateId}/merge", async (req) => mergeSuppliers(depsOf(req), param(req, "duplicateId"), req.body));
  r.serve("POST /v1/suppliers/{supplierId}/requests/drafts", async (req) => draftSupplierRequest(depsOf(req), param(req, "supplierId"), req.body));
  r.serve("POST /v1/suppliers/{supplierId}/requests", async (req) => sendSupplierRequest(depsOf(req), param(req, "supplierId"), req.body));
  r.serve("GET /v1/supplier-form/{token}", async (req) => openSupplierForm(openDepsOf(req), param(req, "token"), req.query));
  r.serve("POST /v1/supplier-form/{token}", async (req) => answerSupplierForm(openDepsOf(req), param(req, "token"), req.body));
  r.serve("POST /v1/supplier-form/{token}/code", async (req) => supplierFormCode(openDepsOf(req), param(req, "token")));
}
