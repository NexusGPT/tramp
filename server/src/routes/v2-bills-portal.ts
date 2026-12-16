/**
 * The supplier portal's nine routes (contracts/src/v2/route-table.ts, file v2-bills-portal; bill-pay.md 4.13 and
 * section 6). The two sign-in routes are open; the seven others need a portal session, checked FIRST in each handler
 * (the core leaves non-session version 2 routes to their handler), then the input is parsed. Each handler sets its
 * route's status from the table. The use cases are in server/src/areas/bills-portal/.
 */
import type { FastifyReply, FastifyRequest } from "fastify";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { BillParams, CodeBody, CommentBody, InvoiceBody, parseOr400, SessionBody, ShareBody, ShareParams, SupplierParams, SupplierPatchBody, SupplierQuery } from "../areas/bills-portal/shapes.js";
import { addPortalComment } from "../areas/bills-portal/usecases/add-portal-comment.js";
import { portalAccessOf } from "../areas/bills-portal/usecases/portal-access.js";
import type { PortalAccess } from "../areas/bills-portal/usecases/portal-access.js";
import { listPortalBills, listPortalPayments } from "../areas/bills-portal/usecases/portal-lists.js";
import { openPortalSession, requestPortalCode } from "../areas/bills-portal/usecases/portal-sign-in.js";
import { revokeShare, shareProfile } from "../areas/bills-portal/usecases/profile-shares.js";
import { sendPortalInvoice } from "../areas/bills-portal/usecases/send-portal-invoice.js";
import { updatePortalSupplier } from "../areas/bills-portal/usecases/update-portal-supplier.js";
import type { UseCaseContext } from "../ports/index.js";

type PortalWork = (ctx: UseCaseContext, access: PortalAccess, request: FastifyRequest) => Promise<unknown>;

/** A portal route: the session first, then the work, then the table's status. */
const portal =
  (status: number, work: PortalWork) =>
  async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    const ctx = ctxOf(request);
    const access = await portalAccessOf(ctx, request);
    const result = await work(ctx, access, request);
    reply.code(status);
    return result;
  };

export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/portal/auth/code", async (request, reply) => {
    const body = parseOr400(CodeBody, request.body);
    const result = await requestPortalCode(ctxOf(request), body);
    reply.code(201);
    return result;
  });
  r.serve("POST /v1/portal/auth/session", async (request, reply) => {
    const body = parseOr400(SessionBody, request.body);
    const result = await openPortalSession(ctxOf(request), body);
    reply.code(201);
    return result;
  });
  r.serve("GET /v1/portal/bills", portal(200, (ctx, access, request) => listPortalBills(ctx, access, parseOr400(SupplierQuery, request.query))));
  r.serve("GET /v1/portal/payments", portal(200, (ctx, access, request) => listPortalPayments(ctx, access, parseOr400(SupplierQuery, request.query))));
  r.serve(
    "POST /v1/portal/bills/{billId}/comments",
    portal(201, (ctx, access, request) => addPortalComment(ctx, access, parseOr400(BillParams, request.params).billId, parseOr400(CommentBody, request.body).body)),
  );
  r.serve("POST /v1/portal/invoices", portal(200, (ctx, access, request) => sendPortalInvoice(ctx, access, parseOr400(InvoiceBody, request.body))));
  r.serve("POST /v1/portal/shares", portal(200, (ctx, access, request) => shareProfile(ctx, access, parseOr400(ShareBody, request.body))));
  r.serve("DELETE /v1/portal/shares/{shareId}", portal(200, (ctx, access, request) => revokeShare(ctx, access, parseOr400(ShareParams, request.params).shareId)));
  r.serve(
    "PATCH /v1/portal/supplier/{supplierId}",
    portal(200, (ctx, access, request) => updatePortalSupplier(ctx, access, parseOr400(SupplierParams, request.params).supplierId, parseOr400(SupplierPatchBody, request.body))),
  );
}
