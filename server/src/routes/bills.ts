import { BillsApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { addBill } from "../usecases/add-bill.js";
import { approveBill } from "../usecases/approve-bill.js";
import { correctBill, submitBill } from "../usecases/correct-bill.js";
import { getBill } from "../usecases/get-bill.js";
import { listBills } from "../usecases/list-bills.js";
import { rejectBill } from "../usecases/reject-bill.js";

/**
 * The bill routes of contracts/src/routes.ts (file "bills"). Thin: the registrar already validated each input
 * against the contract; it is parsed again here into its type (never cast), then the use case runs.
 * POST /v1/bills/{billId}/payment-order is api-payments' (payments.ts).
 */
export default function routes(r: RouteRegistrar): void {
  const id = (params: unknown) => BillsApi.BillParams.parse(params);
  r.serve("GET /v1/bills", async (q) => listBills(ctxOf(q), { params: undefined, query: BillsApi.ListBillsQuery.parse(q.query ?? {}), body: undefined }));
  r.serve("POST /v1/bills", async (q) => addBill(ctxOf(q), { params: undefined, query: undefined, body: BillsApi.AddBillBody.parse(q.body) }));
  r.serve("GET /v1/bills/{billId}", async (q) => getBill(ctxOf(q), { params: id(q.params), query: undefined, body: undefined }));
  r.serve("PATCH /v1/bills/{billId}", async (q) => correctBill(ctxOf(q), { params: id(q.params), query: undefined, body: BillsApi.CorrectBillBody.parse(q.body) }));
  r.serve("POST /v1/bills/{billId}/submit", async (q) => submitBill(ctxOf(q), { params: id(q.params), query: undefined, body: undefined }));
  r.serve("POST /v1/bills/{billId}/approve", async (q) => approveBill(ctxOf(q), { params: id(q.params), query: undefined, body: BillsApi.ApproveBillBody.parse(q.body) }));
  r.serve("POST /v1/bills/{billId}/reject", async (q) => rejectBill(ctxOf(q), { params: id(q.params), query: undefined, body: BillsApi.RejectBillBody.parse(q.body) }));
}
