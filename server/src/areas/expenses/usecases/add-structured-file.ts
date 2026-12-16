import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { FileIn } from "../input.js";
import { loadExpense } from "../load.js";
import { bytesOf, pairDocument, storeDocument } from "../receipts.js";
import { requirementsOf, saveRequirements } from "../requirements.js";
import { readStructured } from "../structured-file.js";

export const StructuredBody = z.object({ file: FileIn }).strict();

/**
 * POST /v1/expenses/{expenseId}/structured-file (row 25): the e-invoice of the payment, UBL or Factur-X XML, its own
 * requirement beside the receipt. Its total and date are read from the XML itself; a file that is neither is `invalid`.
 * Another expense already holding a file with the same number and total is a duplicate warning.
 */
export async function addStructuredFile(ctx: UseCaseContext, expenseId: string, body: z.infer<typeof StructuredBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const x = await loadExpense(db.pool, session, expenseId);
  if (x.spenderPersonId !== session.personId) throw new ApiFailure("not_allowed", "only the person who paid adds the structured file");
  const bytes = bytesOf(body.file, "body.file.contentBase64");
  const read = readStructured(Buffer.from(bytes).toString("utf8"));
  const dup = await db.pool.query<{ id: string }>(
    `SELECT d.id FROM document d WHERE d.entity_id = $1 AND d.source = 'structured_file' AND d.read->>'invoiceNumber' = $2 AND (d.read->'total'->>'cents')::bigint = $3 LIMIT 1`,
    [x.entityId, read.invoiceNumber ?? "", read.total?.cents ?? -1],
  );
  const id = await withTransaction(db, async (c) => {
    const documentId = await storeDocument(c, ctx.ports, { entityId: x.entityId, file: body.file, bytes, source: "structured_file", read, createdBy: session.personId });
    await pairDocument(c, x, documentId, session.personId, ctx.ports.clock.now());
    await saveRequirements(c, x, await requirementsOf(c, x));
    return documentId;
  });
  return { id, document: { id, fileName: body.file.fileName, source: "structured_file" }, read, duplicateOf: dup.rows[0]?.id ?? null };
}
