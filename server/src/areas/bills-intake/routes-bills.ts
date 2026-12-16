import type { RouteRegistrar } from "../../ports/index.js";
import { body, created, ctx, param } from "./serve.js";
import { addBillDocument, AddDocumentBody } from "./usecases/add-bill-document.js";
import { approveBills, ApproveBillsBody } from "./usecases/approve-bills.js";
import { archiveBill, ArchiveBody } from "./usecases/archive-bill.js";
import { AddCommentBody, addBillComment, listBillComments } from "./usecases/bill-comments.js";
import { LinkBody, linkBill, unlinkBill } from "./usecases/bill-links.js";
import { copyBill } from "./usecases/copy-bill.js";
import { DismissBody, dismissAlert } from "./usecases/dismiss-alert.js";
import { getBillActivity } from "./usecases/get-bill-activity.js";
import { HoldBody, holdBill } from "./usecases/hold-bill.js";
import { ImportBody, importBills } from "./usecases/import-bills.js";
import { ImportOpenBody, importOpenBills } from "./usecases/import-open-bills.js";
import { moveBillDocument, MoveDocumentBody } from "./usecases/move-bill-document.js";
import { remindApprover } from "./usecases/remind-approver.js";
import { resubmitBill } from "./usecases/resubmit-bill.js";
import { CreateSeriesBody, createSeries, endSeries, listSeries, UpdateSeriesBody, updateSeries } from "./usecases/series.js";

/** The 21 requests on bills and bill series of v2-bills-intake (bill-pay.md section 6). */
export function serveBills(r: RouteRegistrar): void {
  const bill = (q: Parameters<typeof param>[0]) => param(q, "billId");
  r.serve("POST /v1/bills/approve", async (q) => approveBills(ctx(q), body(ApproveBillsBody, q)));
  r.serve("POST /v1/bills/imports", async (q, reply) => created(reply, await importBills(ctx(q), body(ImportBody, q))));
  r.serve("POST /v1/bills/sync-imports", async (q, reply) => created(reply, await importOpenBills(ctx(q), body(ImportOpenBody, q))));
  r.serve("GET /v1/bills/{billId}/activity", async (q) => getBillActivity(ctx(q), bill(q)));
  r.serve("POST /v1/bills/{billId}/alerts/{alertId}/dismiss", async (q) => dismissAlert(ctx(q), bill(q), param(q, "alertId"), body(DismissBody, q)));
  r.serve("POST /v1/bills/{billId}/archive", async (q) => archiveBill(ctx(q), bill(q), body(ArchiveBody, q)));
  r.serve("GET /v1/bills/{billId}/comments", async (q) => listBillComments(ctx(q), bill(q)));
  r.serve("POST /v1/bills/{billId}/comments", async (q, reply) => created(reply, await addBillComment(ctx(q), bill(q), body(AddCommentBody, q))));
  r.serve("POST /v1/bills/{billId}/copy", async (q) => copyBill(ctx(q), bill(q)));
  r.serve("POST /v1/bills/{billId}/documents", async (q, reply) => created(reply, await addBillDocument(ctx(q), bill(q), body(AddDocumentBody, q))));
  r.serve("POST /v1/bills/{billId}/documents/{documentId}/move", async (q) => moveBillDocument(ctx(q), bill(q), param(q, "documentId"), body(MoveDocumentBody, q)));
  r.serve("POST /v1/bills/{billId}/hold", async (q) => holdBill(ctx(q), bill(q), body(HoldBody, q), true));
  r.serve("DELETE /v1/bills/{billId}/hold", async (q) => holdBill(ctx(q), bill(q), {}, false));
  r.serve("PUT /v1/bills/{billId}/links/{otherBillId}", async (q) => linkBill(ctx(q), bill(q), param(q, "otherBillId"), body(LinkBody, q)));
  r.serve("DELETE /v1/bills/{billId}/links/{otherBillId}", async (q) => unlinkBill(ctx(q), bill(q), param(q, "otherBillId")));
  r.serve("POST /v1/bills/{billId}/remind", async (q) => remindApprover(ctx(q), bill(q)));
  r.serve("POST /v1/bills/{billId}/resubmit", async (q) => resubmitBill(ctx(q), bill(q)));
  r.serve("GET /v1/bill-series", async (q) => listSeries(ctx(q)));
  r.serve("POST /v1/bill-series", async (q, reply) => created(reply, await createSeries(ctx(q), body(CreateSeriesBody, q))));
  r.serve("PATCH /v1/bill-series/{seriesId}", async (q) => updateSeries(ctx(q), param(q, "seriesId"), body(UpdateSeriesBody, q)));
  r.serve("DELETE /v1/bill-series/{seriesId}", async (q) => endSeries(ctx(q), param(q, "seriesId")));
}
