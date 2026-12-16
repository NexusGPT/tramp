import type { RouteRegistrar } from "../../../ports/index.js";
import { addBankAccount } from "../usecases/add-bank-account.js";
import { addContact } from "../usecases/add-contact.js";
import { archiveBankAccount } from "../usecases/archive-bank-account.js";
import { deleteContact } from "../usecases/delete-contact.js";
import { listBankAccounts } from "../usecases/list-bank-accounts.js";
import { listContacts } from "../usecases/list-contacts.js";
import { addFile, listFiles } from "../usecases/supplier-files.js";
import { updateContact } from "../usecases/update-contact.js";
import { depsOf, notBuiltBecause, param } from "./gate.js";

/** vendors.md section 6, a supplier's details: bank accounts (SUP-11), contacts (SUP-04), files (SUP-10), field values. */
export function serveDetails(r: RouteRegistrar): void {
  const sid = (req: Parameters<typeof param>[0]) => param(req, "supplierId");
  r.serve("GET /v1/suppliers/{supplierId}/bank-accounts", async (req) => listBankAccounts(depsOf(req), sid(req)));
  r.serve("POST /v1/suppliers/{supplierId}/bank-accounts", async (req) => addBankAccount(depsOf(req), sid(req), req.body));
  r.serve("POST /v1/suppliers/{supplierId}/bank-accounts/{accountId}/archive", async (req) => archiveBankAccount(depsOf(req), sid(req), param(req, "accountId")));
  r.serve("GET /v1/suppliers/{supplierId}/contacts", async (req) => listContacts(depsOf(req), sid(req)));
  r.serve("POST /v1/suppliers/{supplierId}/contacts", async (req) => addContact(depsOf(req), sid(req), req.body));
  r.serve("PATCH /v1/suppliers/{supplierId}/contacts/{contactId}", async (req) => updateContact(depsOf(req), sid(req), param(req, "contactId"), req.body));
  r.serve("DELETE /v1/suppliers/{supplierId}/contacts/{contactId}", async (req) => deleteContact(depsOf(req), sid(req), param(req, "contactId")));
  r.serve("GET /v1/suppliers/{supplierId}/files", async (req) => listFiles(depsOf(req), sid(req)));
  r.serve("POST /v1/suppliers/{supplierId}/files", async (req) => addFile(depsOf(req), sid(req), req.body));
  r.serve("POST /v1/suppliers/{supplierId}/files/{fileId}/versions", async (req) => addFile(depsOf(req), sid(req), req.body, param(req, "fileId")));
  r.serve(
    "PUT /v1/suppliers/{supplierId}/fields/{fieldId}",
    notBuiltBecause("setFieldValue", "supplier_field_value.field_id references accounting_field (af_) in 0003, not supplier_field (sfd_): the misread class of docs/CORE-SEAMS-V2.md, schema-seams-v2"),
  );
}
