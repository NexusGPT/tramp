/**
 * sendPortalInvoice (bill-pay.md BILL-77, P2): a supplier sends an invoice (its file and its fields) to one payer
 * entity; it lands as a draft (version 1 stage `to_check`) in that entity's bills, labelled "From the supplier portal":
 * its source and origin are `portal` (migration 0004). The IBAN is the
 * last account the payer already pays this supplier on; the portal never types one (a new account is BILL-74's
 * supplier_change). An entity outside the supplier's organisation, or a supplier with no account on file → invalid.
 */
import type { z } from "zod";
import { documentFileKey } from "../../../adapters/files/keys.js";
import { dbOf, newId, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { InvoiceBody } from "../shapes.js";
import { actingForNamedOrOnly } from "./portal-access.js";
import type { PortalAccess } from "./portal-access.js";
import { filePortalEvent } from "./portal-event.js";

/** docs/CONSTANTS.md C19 MAX_UPLOAD_BYTES, as version 1's addBill. */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const PORTAL_LABEL = "From the supplier portal";
const invalid = (path: string, problem: string, message: string): ApiFailure => new ApiFailure("invalid", message, { fields: [{ path, problem }] });

export async function sendPortalInvoice(ctx: UseCaseContext, access: PortalAccess, body: z.infer<typeof InvoiceBody>): Promise<{ id: string; status: "Submitted"; label: string }> {
  const acting = actingForNamedOrOnly(access, body.supplierId);
  const db = dbOf(ctx);
  const entity = (await db.pool.query(`SELECT 1 FROM entity WHERE id = $1 AND organisation_id = $2`, [body.entityId, acting.organisationId])).rowCount ?? 0;
  if (entity === 0) throw invalid("/entityId", "not a payer of this supplier", "this entity is not one this supplier can bill through the portal");
  const known = (await db.pool.query<{ known_ibans: string[] }>(`SELECT known_ibans FROM supplier WHERE id = $1`, [acting.supplierId])).rows[0]?.known_ibans ?? [];
  const iban = known[known.length - 1];
  if (iban === undefined) throw invalid("/supplierId", "no bank account on file", "the payer has no bank account of yours on file: send your bank details first");
  const text = body.file.contentBase64.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw invalid("/file/contentBase64", "not base64", "the file is not base64");
  const bytes = new Uint8Array(Buffer.from(text, "base64"));
  if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) throw invalid("/file/contentBase64", "size", `the file holds ${bytes.length} bytes; an invoice file holds 1 to ${MAX_UPLOAD_BYTES}`);
  const billId = newId("bill");
  const fileKey = documentFileKey(body.entityId, billId, body.file.fileName);
  await ctx.ports.files.put({ key: fileKey, bytes, contentType: body.file.contentType });
  const at = ctx.ports.clock.now();
  const { fields } = body;
  await withTransaction(db, async (tx) => {
    await tx.query(
      `INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, issued_on, due_on, iban, reference, file_key, source, origin, stage, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, 'EUR', $6::date, $7::date, $8, NULL, $9, 'portal', 'portal', 'to_check', NULL, $10::timestamptz)`,
      [billId, body.entityId, acting.supplierId, fields.number, fields.total.cents, fields.issuedOn ?? null, fields.dueOn, iban, fileKey, at],
    );
    await filePortalEvent(tx, db, { ...acting, action: "sendPortalInvoice", recordId: billId, subjectType: "bill", entityId: body.entityId, at, detail: { source: "supplier_portal" } });
  });
  return { id: billId, status: "Submitted", label: PORTAL_LABEL };
}
