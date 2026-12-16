import { ReadValues } from "@tramp/contracts";
import { documentFileKey } from "../../adapters/files/index.js";
import { newId } from "../../core/index.js";
import { supplierFor } from "../../usecases/add-bill.js";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES } from "./constants.js";
import type { IntakeHandler, IntakeHandling } from "./handlers.js";

/** The read values a bill row cannot exist without (the bill table's NOT NULL columns, as add-bill.ts). */
const NEEDED = ["supplier", "invoiceNumber", "total", "dueOn", "iban"] as const;

/**
 * The bills FALLBACK (EXT-25): until bill-pay's intake (BILL-01, part svc-bills-intake) registers its handler, each
 * invoice attachment of a bills-address email becomes a draft bill through version 1's add-bill path: the reading
 * port, the organisation's supplier by name, a bill at stage to_check of the address's entity, source mailbox, made
 * by nobody, carrying the email it came from (origin, intake_mail_id and the mail fields of 0004, read by the mail
 * bar). A shared address (no entity) waits for BILL-25's entity choice: not handled now.
 * A reader that is down throws: nothing of this email is written and the next run reads it again.
 */
export const handBillFallback: IntakeHandler = async ({ sql, ports, now, intakeMailId, mail, address }) => {
  if (address.entityId === null) return null;
  const entityId = address.entityId;
  const files = mail.attachments.filter((f) => UPLOAD_TYPES.includes(f.contentType));
  if (files.length === 0) return outcomeOf("no_attachment", [], [{ name: "(none)", why: "no PDF, JPEG, PNG or WebP attached" }]);
  const billIds: string[] = [];
  const skipped: Array<{ name: string; why: string }> = [];
  for (const file of files) {
    if (file.bytes.length === 0 || file.bytes.length > MAX_UPLOAD_BYTES) {
      skipped.push({ name: file.fileName, why: `size ${file.bytes.length} bytes; a bill file holds 1 to ${MAX_UPLOAD_BYTES}` });
      continue;
    }
    const read = ReadValues.parse(await ports.reader.read({ kind: "bill", bytes: file.bytes, contentType: file.contentType, fileName: file.fileName }));
    const missing = NEEDED.filter((k) => read[k] === null);
    if (missing.length > 0) {
      skipped.push({ name: file.fileName, why: `could not read the ${missing.join(", ")}` });
      continue;
    }
    const billId = newId("bill");
    const fileKey = documentFileKey(entityId, billId, file.fileName);
    await ports.files.put({ key: fileKey, bytes: file.bytes, contentType: file.contentType });
    const supplierId = await supplierFor(sql, address.organisationId, read.supplier ?? "");
    // each amount keeps the currency it was read in (multi-entity.md 5.6): a $1,200.00 read is a $1,200.00 bill
    await sql(
      `INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, vat_cents, vat_currency, issued_on, due_on, iban, reference, file_key, source, stage, created_by, created_at,
                         origin, intake_mail_id, mail_from, mail_subject, mail_received_at)
       VALUES ($1, $2, $3, $4, $5, $18, $6, $7, $8::date, $9::date, $10, $11, $12, 'mailbox', 'to_check', NULL, $13::timestamptz, 'mailbox', $14, $15, $16, $17::timestamptz)`,
      [billId, entityId, supplierId, read.invoiceNumber, read.total?.cents, read.vat?.cents ?? null, read.vat?.currency ?? null, read.date, read.dueOn, read.iban, read.reference, fileKey, now, intakeMailId, mail.from, mail.subject, mail.receivedAt, read.total?.currency],
    );
    billIds.push(billId);
  }
  return outcomeOf(billIds.length > 0 ? "drafts" : "unreadable", billIds, skipped.length > 0 ? skipped : null);
};

function outcomeOf(outcome: IntakeHandling["outcome"], billIds: string[], skippedFiles: IntakeHandling["skippedFiles"]): IntakeHandling {
  return { outcome, reason: null, billIds, madeIds: [], skippedFiles, replyState: "none" };
}

