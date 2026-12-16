import { V2 } from "@tramp/contracts";
import type { FastifyRequest } from "fastify";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import {
  AddCreditBody, ApplyCreditBody, CreateRunBody, CreditsQuery, FeeFormParams, OutsidePaymentsBody, PaidElsewhereBody, ReleaseRunBody, RetryBody,
  SendRemittanceBody, parse, pathParam,
} from "../areas/bills-pay/input.js";
import { markPaidElsewhere, markUnpaid } from "../areas/bills-pay/usecases/bills.js";
import { addCredit, applyCredit, listCredits } from "../areas/bills-pay/usecases/credits.js";
import { importOutsidePayments } from "../areas/bills-pay/usecases/fee-form.js";
import { cancelPaymentOrder, retryPaymentOrders } from "../areas/bills-pay/usecases/orders.js";
import { getRemittance, sendRemittance } from "../areas/bills-pay/usecases/remittance.js";
import { createPaymentRun, releasePaymentRun } from "../areas/bills-pay/usecases/runs.js";
import { wireBillsPay } from "../areas/bills-pay/wiring.js";

/**
 * Version 2 routes of bill-pay.md (contracts/src/v2/route-table.ts, file "v2-bills-pay"): payment runs and their
 * release, order retry and cancel, remittance advice, paid outside tramp, supplier credits, the fee form's outside
 * payments. Every route is a session route: the core checks the session, the path ids' scope and the right before the
 * handler; each handler checks its body and calls one use case. Pay itself (createPaymentOrder) is in payments.ts.
 */
export default function routes(r: RouteRegistrar): void {
  wireBillsPay(r.ports, r.db ?? null);
  const serve = (key: string, handler: (request: FastifyRequest) => Promise<unknown>): void => {
    const spec = V2.v2RouteOf(key);
    if (spec === undefined || spec.file !== "v2-bills-pay") throw new Error(`v2-bills-pay serves ${key}, which the version 2 route table does not give it`);
    r.serve(key, async (request, reply) => {
      const answer = await handler(request);
      reply.code(spec.status);
      return answer;
    });
  };
  const log = (request: FastifyRequest) => (line: string) => request.log.warn(line);
  const p = (request: FastifyRequest, name: string) => pathParam(request.params, name);

  serve("POST /v1/bills/{billId}/paid-elsewhere", (q) => markPaidElsewhere(ctxOf(q), p(q, "billId"), parse(PaidElsewhereBody, q.body, "body")));
  serve("DELETE /v1/bills/{billId}", (q) => markUnpaid(ctxOf(q), p(q, "billId")));
  serve("POST /v1/fee-forms/{entityId}/{year}/outside-payments", (q) => {
    const params = parse(FeeFormParams, q.params, "path");
    return importOutsidePayments(ctxOf(q), params.entityId, params.year, parse(OutsidePaymentsBody, q.body, "body"));
  });
  serve("POST /v1/payment-orders/retry", (q) => retryPaymentOrders(ctxOf(q), parse(RetryBody, q.body, "body"), log(q)));
  serve("POST /v1/payment-orders/{orderId}/cancel", (q) => cancelPaymentOrder(ctxOf(q), p(q, "orderId")));
  serve("GET /v1/payment-orders/{orderId}/remittance", (q) => getRemittance(ctxOf(q), p(q, "orderId")));
  serve("POST /v1/payment-orders/{orderId}/remittance/send", (q) => sendRemittance(ctxOf(q), p(q, "orderId"), parse(SendRemittanceBody, q.body, "body")));
  serve("POST /v1/payment-runs", (q) => createPaymentRun(ctxOf(q), parse(CreateRunBody, q.body, "body")));
  serve("POST /v1/payment-runs/{batchId}/release", (q) => releasePaymentRun(ctxOf(q), p(q, "batchId"), parse(ReleaseRunBody, q.body, "body"), log(q)));
  serve("GET /v1/supplier-credits", (q) => listCredits(ctxOf(q), parse(CreditsQuery, q.query, "query")));
  serve("POST /v1/supplier-credits", (q) => addCredit(ctxOf(q), parse(AddCreditBody, q.body, "body")));
  serve("POST /v1/supplier-credits/{creditId}/apply", (q) => applyCredit(ctxOf(q), p(q, "creditId"), parse(ApplyCreditBody, q.body, "body")));
}
