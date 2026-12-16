import type { RouteRegistrar } from "../../ports/index.js";
import { body, created, ctx, param, query } from "./serve.js";
import { getBillRules, UpdateRulesBody, updateBillRules } from "./usecases/bill-rules.js";
import { ConfirmForwardingBody, confirmForwarding } from "./usecases/confirm-forwarding.js";
import { AgeingQuery, exportAgeing } from "./usecases/export-ageing.js";
import { ExportTableBody, exportTable } from "./usecases/export-table.js";
import { getGroupPayables, GroupQuery } from "./usecases/group-payables.js";
import { AddRuleBody, addIntakeRule, RemoveRuleQuery, removeIntakeRule } from "./usecases/intake-rules.js";
import { getBillIntake, UpdateIntakeBody, updateBillIntake } from "./usecases/intake-settings.js";
import { IntakeLogQuery, listIntakeMail } from "./usecases/list-intake-mail.js";
import { FeeFormBody, feeForm, InviteBody, inviteSupplier, openShare } from "./usecases/portal-calls.js";
import { SaveLoginBody, saveSupplierLogin } from "./usecases/save-supplier-login.js";
import { finishUpload, StartUploadBody, startUpload } from "./usecases/uploads.js";

/** The 20 requests on bill intake, rules, exports, uploads and the portal-backed calls of v2-bills-intake. */
export function serveIntake(r: RouteRegistrar): void {
  r.serve("GET /share/{token}", async (q) => openShare(ctx(q), param(q, "token")));
  r.serve("GET /v1/bill-intake", async (q) => getBillIntake(ctx(q)));
  r.serve("PUT /v1/bill-intake", async (q) => updateBillIntake(ctx(q), body(UpdateIntakeBody, q)));
  r.serve("POST /v1/bill-intake/forwarding/confirm", async (q) => confirmForwarding(ctx(q), body(ConfirmForwardingBody, q)));
  r.serve("GET /v1/bill-intake/log", async (q) => listIntakeMail(ctx(q), query(IntakeLogQuery, q)));
  r.serve("PUT /v1/bill-intake/logins/{supplierId}", async (q) => saveSupplierLogin(ctx(q), param(q, "supplierId"), body(SaveLoginBody, q)));
  r.serve("POST /v1/bill-intake/rules", async (q, reply) => created(reply, await addIntakeRule(ctx(q), body(AddRuleBody, q))));
  r.serve("DELETE /v1/bill-intake/rules", async (q) => removeIntakeRule(ctx(q), query(RemoveRuleQuery, q)));
  r.serve("GET /v1/bill-rules", async (q) => getBillRules(ctx(q)));
  r.serve("PUT /v1/bill-rules", async (q) => updateBillRules(ctx(q), body(UpdateRulesBody, q)));
  r.serve("GET /v1/entities/{entityId}/payables/ageing", async (q) => exportAgeing(ctx(q), param(q, "entityId"), query(AgeingQuery, q)));
  r.serve("GET /v1/group/payables", async (q) => getGroupPayables(ctx(q), query(GroupQuery, q)));
  r.serve("POST /v1/tables/{tableKey}/export", async (q) => exportTable(ctx(q), param(q, "tableKey"), body(ExportTableBody, q)));
  r.serve("POST /v1/uploads", async (q, reply) => created(reply, await startUpload(ctx(q), body(StartUploadBody, q))));
  r.serve("POST /v1/uploads/{uploadId}/done", async (q) => finishUpload(ctx(q), param(q, "uploadId")));
  r.serve("POST /v1/suppliers/{supplierId}/portal-invite", async (q, reply) => created(reply, await inviteSupplier(ctx(q), param(q, "supplierId"), body(InviteBody, q))));
  const form = (q: Parameters<typeof param>[0]) => ({ entityId: param(q, "entityId"), year: param(q, "year") });
  r.serve("GET /v1/fee-forms/{entityId}/{year}", async (q) => feeForm(ctx(q), "getFeeForm", { ...form(q), query: q.query }));
  r.serve("POST /v1/fee-forms/{entityId}/{year}/write", async (q) => feeForm(ctx(q), "writeFeeForm", { ...form(q), body: body(FeeFormBody, q) }));
  r.serve("POST /v1/fee-forms/{entityId}/{year}/correct", async (q) => feeForm(ctx(q), "correctFeeForm", { ...form(q), body: body(FeeFormBody, q) }));
  r.serve("POST /v1/fee-forms/{entityId}/{year}/lines/{lineId}/send", async (q) => feeForm(ctx(q), "sendLine", { ...form(q), lineId: param(q, "lineId"), body: body(FeeFormBody, q) }));
}
