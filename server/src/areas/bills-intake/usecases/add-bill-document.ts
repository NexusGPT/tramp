import { z } from "zod";
import { documentFileKey } from "../../../adapters/files/keys.js";
import { newId } from "../../../core/ids.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { sha256Of } from "../intake/draft.js";
import { inTransaction } from "../store.js";
import { FileField, markUsed, takeFile } from "./file-input.js";
import { billInScope, partsOf } from "./kit.js";

/** POST /v1/bills/{billId}/documents (addBillDocument): one more file on a bill, with its role (bill-pay.md:401). */
export const AddDocumentBody = z.object({ file: FileField, role: z.enum(["invoice", "email", "supporting", "credit_memo", "xml_einvoice", "remittance"]) }).strict();

export async function addBillDocument(ctx: UseCaseContext, billId: string, body: z.infer<typeof AddDocumentBody>) {
  const { session, pool } = partsOf(ctx);
  return inTransaction(pool, async (sql) => {
    const bill = await billInScope(sql, session, billId);
    const file = await takeFile(sql, ctx.ports, session.organisationId, body.file);
    const id = newId("document");
    const key = documentFileKey(bill.entity_id, id, file.fileName);
    await ctx.ports.files.put({ key, bytes: file.bytes, contentType: file.contentType });
    const now = ctx.ports.clock.now();
    await sql(
      `INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_by, created_at, bill_id, role, sha256) VALUES ($1, $2, $3, $4, $5, 'upload', NULL, $6, $7::timestamptz, $8, $9, $10)`,
      [id, bill.entity_id, key, file.fileName, file.contentType, session.personId, now, bill.id, body.role, sha256Of(file.bytes)],
    );
    await markUsed(sql, file.uploadId, "document", id);
    return { id, billId: bill.id, role: body.role, fileName: file.fileName, contentType: file.contentType, sizeBytes: file.bytes.length, createdAt: now };
  });
}
