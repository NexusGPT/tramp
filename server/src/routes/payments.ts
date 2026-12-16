import { BillsApi, PaymentsApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { createPaymentOrder } from "../usecases/create-payment-order.js";

/**
 * GET /payments/done (getPaymentReturn, contract 0.2.1): where the bank sends a person back after they approve a
 * payment in their bank's app. Open, no session, the same page for everyone: it names no payment, no bill, no
 * amount, and it never reads what the bank adds to the link (the page
 * holds no data about the payment). no-referrer keeps those additions from leaving the page; nothing runs on it.
 */
export const PAYMENT_RETURN_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>tramp</title>
<style>body{margin:0;font:17px/1.5 -apple-system,system-ui,sans-serif;background:#f6f7f9;color:#14161a}main{max-width:28rem;margin:0 auto;padding:3rem 1.25rem}h1{font-size:1.35rem;margin:0 0 .25rem}p{margin:0 0 1.75rem;color:#4a4f57}@media (prefers-color-scheme:dark){body{background:#111317;color:#f1f2f4}p{color:#a9aeb6}}</style>
</head><body><main>
<section lang="fr"><h1>Votre paiement est chez votre banque.</h1><p>Vous pouvez revenir dans tramp.</p></section>
<section lang="nl"><h1>Uw betaling is bij uw bank.</h1><p>U kunt teruggaan naar tramp.</p></section>
<section lang="en"><h1>Your payment is with your bank.</h1><p>You can go back to tramp.</p></section>
</main></body></html>
`;

const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/bills/{billId}/payment-order", async (request) =>
    createPaymentOrder(
      ctxOf(request),
      { params: BillsApi.BillParams.parse(request.params), query: undefined, body: PaymentsApi.CreatePaymentOrderBody.parse(request.body ?? {}) },
      (line) => request.log.warn(line),
    ),
  );
  r.serve("GET /payments/done", async (_request, reply) => reply.code(200).headers(PAGE_HEADERS).send(PAYMENT_RETURN_PAGE));
}
