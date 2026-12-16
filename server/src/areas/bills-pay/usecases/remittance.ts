import { createHash } from "node:crypto";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { Session, UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { Db } from "../adapters/postgres.js";
import { drawRemittancePdf } from "../adapters/remittance-pdf.js";
import { REMITTANCE_LINK_SECONDS } from "../constants.js";
import { remittanceLines } from "../domain.js";

/** The subject a remittance's tap token names: the payment order itself (the lead's ruling; svc-notices issues it). */
export const REMITTANCE_TAP_SUBJECT = "payment_order";

interface Facts {
  orderId: string;
  entityId: string;
  entityName: string;
  mailbox: string | null;
  billId: string;
  billNumber: string;
  supplier: string;
  supplierEmail: string | null;
  amount: { cents: number; currency: string };
  reference: string;
  movementId: string | null;
  paidOn: string;
}

async function factsOf(db: Db, s: Session, orderId: string): Promise<Facts> {
  const r = await db.query(
    `SELECT po.id, po.entity_id, e.name AS entity_name, e.mailbox, b.id AS bill_id, b.number, s.name AS supplier, s.email AS supplier_email,
            po.amount_cents, po.amount_currency, po.reference, po.movement_id,
            COALESCE(to_char(m.date, 'YYYY-MM-DD'), to_char(po.created_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD')) AS paid_on
     FROM payment_order po JOIN entity e ON e.id = po.entity_id JOIN bill b ON b.id = po.bill_id JOIN supplier s ON s.id = b.supplier_id
     LEFT JOIN movement m ON m.id = po.movement_id
     WHERE po.id = $1 AND po.entity_id = ANY($2::text[]) AND e.organisation_id = $3`,
    [orderId, s.entityIds, s.organisationId],
  );
  const row = r.rows[0];
  if (row === undefined) throw notFound();
  return {
    orderId: row.id, entityId: row.entity_id, entityName: row.entity_name, mailbox: row.mailbox, billId: row.bill_id, billNumber: row.number,
    supplier: row.supplier, supplierEmail: row.supplier_email, amount: { cents: Number(row.amount_cents), currency: row.amount_currency },
    reference: row.reference, movementId: row.movement_id, paidOn: row.paid_on,
  };
}

const fileNameOf = (f: Facts): string => `remittance-${f.billNumber.replace(/[^A-Za-z0-9-]/g, "_")}.pdf`;
const pdfOf = (f: Facts): Uint8Array => drawRemittancePdf(`Remittance advice: ${f.billNumber}`, remittanceLines({ ...f }));

/** GET /v1/payment-orders/{orderId}/remittance (BILL-64): the PDF, stored and handed back as a short-lived link. */
export async function getRemittance(ctx: UseCaseContext, orderId: string): Promise<Record<string, unknown>> {
  const f = await factsOf(dbOf(ctx).pool, sessionOf(ctx), orderId);
  const key = `${f.entityId}/remittances/${f.orderId}.pdf`;
  await ctx.ports.files.put({ key, bytes: pdfOf(f), contentType: "application/pdf" });
  const link = await ctx.ports.files.signedRead({ key, fileName: fileNameOf(f), contentType: "application/pdf", expiresInSeconds: REMITTANCE_LINK_SECONDS });
  return {
    remittance: {
      orderId: f.orderId, endToEndId: f.orderId, billId: f.billId, billNumber: f.billNumber, supplier: f.supplier, amount: f.amount,
      paidOn: f.paidOn, reference: f.reference, movementId: f.movementId, fileKey: key, file: link,
    },
  };
}

/**
 * POST /v1/payment-orders/{orderId}/remittance/send (BILL-64, HR-BILL-08): a remittance leaves only after the person's
 * tap. The one-use tap token of the draft (svc-notices' draftOutsideMessage, subject payment_order) is claimed in ONE
 * conditional update (this person, this order, unused, unexpired) before the mail; no token, a made-up one or a used one
 * answers not_allowed and nothing leaves. A mailbox that fails frees the token, so the next tap is the only retry.
 */
export async function sendRemittance(ctx: UseCaseContext, orderId: string, body: { tapToken?: string }): Promise<Record<string, unknown>> {
  if (body.tapToken === undefined) throw new ApiFailure("not_allowed", "a remittance leaves only after your tap: draft it first, then send it");
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const f = await factsOf(db.pool, session, orderId);
  if (f.supplierEmail === null) throw new ApiFailure("not_allowed", `${f.supplier} has no email address: add one on the supplier first`);
  if (f.mailbox === null) throw new ApiFailure("not_allowed", "this entity has no mailbox to send from");
  const tokenHash = createHash("sha256").update(body.tapToken, "utf8").digest("hex");
  const now = ctx.ports.clock.now();
  await withTransaction(db, async (c) => {
    const used = await c.query(
      `UPDATE tap_token SET used_at = $5 WHERE token_sha256 = $1 AND person_id = $2 AND subject_type = $3 AND subject_id = $4 AND used_at IS NULL AND expires_at > $5::timestamptz`,
      [tokenHash, session.personId, REMITTANCE_TAP_SUBJECT, orderId, now],
    );
    if (used.rowCount !== 1) throw new ApiFailure("not_allowed", "this send needs the one-time code of a fresh draft: draft the remittance again");
  });
  const subject = `Payment of ${f.billNumber}`;
  const text = `Hello,\n\n${f.entityName} paid your bill ${f.billNumber} (${f.amount.currency} ${(f.amount.cents / 100).toFixed(2)}), reference ${f.reference}.\nThe remittance advice is attached.\n`;
  try {
    await ctx.ports.mail.send({ from: f.mailbox, to: f.supplierEmail, subject, body: text, attachments: [{ fileName: fileNameOf(f), contentType: "application/pdf", bytes: pdfOf(f) }] });
  } catch (err) {
    await withTransaction(db, async (c) => {
      await c.query("UPDATE tap_token SET used_at = NULL WHERE token_sha256 = $1 AND person_id = $2", [tokenHash, session.personId]);
    });
    if (err instanceof ApiFailure) throw err;
    throw new ApiFailure("upstream_down", `the mailbox did not send the email: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { id: f.orderId, sent: { orderId: f.orderId, to: f.supplierEmail, from: f.mailbox, subject, at: now } };
}
