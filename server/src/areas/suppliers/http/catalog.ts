import type { RouteRegistrar } from "../../../ports/index.js";
import { softwareUse } from "../usecases/software-use.js";
import { createSupplierCategory, listSupplierCategories } from "../usecases/supplier-categories.js";
import { createSupplierField, deleteSupplierField, listSupplierFields, updateSupplierField } from "../usecases/supplier-fields.js";
import { createSupplierGroup, deleteSupplierGroup, listSupplierGroups, updateSupplierGroup } from "../usecases/supplier-groups.js";
import { depsOf, param, withStatus } from "./gate.js";

/** vendors.md section 6: the organisation's supplier categories, groups and custom fields (SUP-02, SUP-09), and software use (SUP-50). */
export function serveCatalog(r: RouteRegistrar): void {
  r.serve("GET /v1/supplier-categories", async (req) => listSupplierCategories(depsOf(req)));
  r.serve("POST /v1/supplier-categories", withStatus(201, async (req) => createSupplierCategory(depsOf(req), req.body)));
  r.serve("GET /v1/supplier-groups", async (req) => listSupplierGroups(depsOf(req)));
  r.serve("POST /v1/supplier-groups", withStatus(201, async (req) => createSupplierGroup(depsOf(req), req.body)));
  r.serve("PATCH /v1/supplier-groups/{groupId}", async (req) => updateSupplierGroup(depsOf(req), param(req, "groupId"), req.body));
  r.serve("DELETE /v1/supplier-groups/{groupId}", async (req) => deleteSupplierGroup(depsOf(req), param(req, "groupId")));
  r.serve("GET /v1/supplier-fields", async (req) => listSupplierFields(depsOf(req)));
  r.serve("POST /v1/supplier-fields", withStatus(201, async (req) => createSupplierField(depsOf(req), req.body)));
  r.serve("PATCH /v1/supplier-fields/{fieldId}", async (req) => updateSupplierField(depsOf(req), param(req, "fieldId"), req.body));
  r.serve("DELETE /v1/supplier-fields/{fieldId}", async (req) => deleteSupplierField(depsOf(req), param(req, "fieldId")));
  r.serve("GET /v1/software-use", async (req) => softwareUse(depsOf(req), req.query));
}
