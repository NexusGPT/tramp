/**
 * The portal's two lists (bill-pay.md 4.13: "Invoices (status per invoice …), Payments (each payment order …)";
 * BILL-75). A supplier sees only its own records: the supplier named must be one this session speaks for, else 404.
 * Each item names the payer entity the bill was sent to, which the supplier already knows (it addressed the bill).
 * Since migration 0004 a bill may have several payment orders (a refused one and its retry, or parts): the bill's
 * word reads its least advanced live order, so a part still at the bank keeps the bill "Scheduled", not "Paid". An
 * order reaches its bills through bill_id or, for a grouped transfer, payment_order_bill; a payment item names the
 * supplier's own bills it pays and the part of the amount that pays them.
 */
import { dbOf } from "../../../core/index.js";
import { brusselsDateTime } from "../../../ports/clock.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { paymentStatusOf, portalStatusOf } from "../domain/portal-status.js";
import { SHOWN_ORDER_STATES } from "../domain/portal-status.js";
import type { BillStage, OrderState, PaymentStatus, PortalStatus, ShownOrderState } from "../domain/portal-status.js";
import { actingForNamedOrOnly } from "./portal-access.js";
import type { PortalAccess } from "./portal-access.js";

type Money = { cents: number; currency: string };

export interface PortalBill {
  id: string;
  supplierId: string;
  number: string | null;
  total: Money | null;
  issuedOn: string | null;
  dueOn: string | null;
  payer: string;
  status: PortalStatus;
}

export interface PortalPayment {
  id: string;
  bills: Array<{ id: string; number: string | null }>;
  amount: Money;
  createdAt: string;
  status: PaymentStatus;
}

export async function listPortalBills(ctx: UseCaseContext, access: PortalAccess, query: { supplierId?: string | undefined }): Promise<{ items: PortalBill[] }> {
  const acting = actingForNamedOrOnly(access, query.supplierId);
  const rows = await dbOf(ctx).pool.query<{ id: string; supplier_id: string; number: string | null; cents: string | null; currency: string; issued_on: string | null; due_on: string | null; payer: string; stage: BillStage; order_state: OrderState | null }>(
    `SELECT b.id, b.supplier_id, b.number, b.total_cents::text AS cents, b.total_currency AS currency, b.issued_on::text, b.due_on::text, e.name AS payer, b.stage, o.state AS order_state
     FROM bill b JOIN entity e ON e.id = b.entity_id
     LEFT JOIN LATERAL (
       SELECT po.state FROM payment_order po
       WHERE (po.bill_id = b.id OR EXISTS (SELECT 1 FROM payment_order_bill pob WHERE pob.payment_order_id = po.id AND pob.bill_id = b.id))
         AND po.state IN ('draft', 'prepared', 'handed_to_bank_app', 'seen_on_bank')
       ORDER BY CASE po.state WHEN 'draft' THEN 1 WHEN 'prepared' THEN 2 WHEN 'handed_to_bank_app' THEN 3 ELSE 4 END, po.id
       LIMIT 1
     ) o ON true
     WHERE b.supplier_id = $1 AND e.organisation_id = $2 AND b.stage <> 'archived'
     ORDER BY b.due_on DESC NULLS LAST, b.id`,
    [acting.supplierId, acting.organisationId],
  );
  const items = rows.rows.map((r) => ({
    id: r.id,
    supplierId: r.supplier_id,
    number: r.number,
    total: r.cents === null ? null : { cents: Number(r.cents), currency: r.currency },
    issuedOn: r.issued_on,
    dueOn: r.due_on,
    payer: r.payer,
    status: portalStatusOf({ stage: r.stage, orderState: r.order_state }),
  }));
  return { items };
}

export async function listPortalPayments(ctx: UseCaseContext, access: PortalAccess, query: { supplierId?: string | undefined }): Promise<{ items: PortalPayment[] }> {
  const acting = actingForNamedOrOnly(access, query.supplierId);
  const rows = await dbOf(ctx).pool.query<{ id: string; cents: string; currency: string; created_at: Date; state: ShownOrderState; bills: Array<{ id: string; number: string | null }> }>(
    `SELECT po.id, sum(COALESCE(pob.amount_cents, po.amount_cents))::text AS cents, po.amount_currency AS currency, po.created_at, po.state,
            json_agg(json_build_object('id', b.id, 'number', b.number) ORDER BY b.id) AS bills
     FROM payment_order po
     LEFT JOIN payment_order_bill pob ON pob.payment_order_id = po.id
     JOIN bill b ON b.id = COALESCE(pob.bill_id, po.bill_id)
     JOIN entity e ON e.id = b.entity_id
     WHERE b.supplier_id = $1 AND e.organisation_id = $2 AND po.state = ANY ($3::text[])
     GROUP BY po.id, po.amount_currency, po.created_at, po.state
     ORDER BY po.created_at DESC, po.id`,
    [acting.supplierId, acting.organisationId, SHOWN_ORDER_STATES],
  );
  const items = rows.rows.map((r) => ({
    id: r.id,
    bills: r.bills,
    amount: { cents: Number(r.cents), currency: r.currency },
    createdAt: brusselsDateTime(r.created_at),
    status: paymentStatusOf(r.state),
  }));
  return { items };
}
