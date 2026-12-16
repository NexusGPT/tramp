import { ReadValues } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { seesAll } from "../db.js";
import { FileIn, idOf } from "../input.js";
import { loadExpense } from "../load.js";
import { bytesOf, checkOf, pairDocument, reachableDocuments, readReceipt, storeDocument } from "../receipts.js";
import { requirementsOf, saveRequirements } from "../requirements.js";

export const ReceiptBody = z
  .object({ file: FileIn.optional(), documentId: idOf("doc").optional(), source: z.enum(["photo", "upload", "camera_roll", "extension"]).default("photo") })
  .strict()
  .refine((b) => (b.file === undefined) !== (b.documentId === undefined), { message: "send a file or a documentId, one of them" });

/**
 * POST /v1/expenses/{expenseId}/receipts (EXP-09, EXP-10): the person attaches a receipt (a photo, a file, a photo of
 * the camera roll the phone proposed) or reuses a stored document. The answer is the document with its check: amount,
 * supplier and date against the payment, "Checked" or "Not checked" with both values.
 */
export async function addExpenseReceipt(ctx: UseCaseContext, expenseId: string, body: z.infer<typeof ReceiptBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const x = await loadExpense(db.pool, session, expenseId);
  if (x.spenderPersonId !== session.personId && !seesAll(session)) throw new ApiFailure("not_allowed", "only the person who paid or a reviewer adds a receipt");
  if (x.state === "closed" || x.state === "rejected") throw new ApiFailure("conflict", `this expense is ${x.state}`);
  let read: ReadValues | null = null;
  let fileName = "";
  const file = body.file;
  const bytes = file === undefined ? null : bytesOf(file, "body.file.contentBase64");
  if (file !== undefined && bytes !== null) {
    read = await readReceipt(ctx.ports, file, bytes);
    fileName = file.fileName;
  } else {
    if (body.documentId === undefined || !(await reachableDocuments(db.pool, session, [body.documentId]))) throw notFound();
    const r = await db.pool.query<{ read: unknown; fileName: string }>(`SELECT read, file_name AS "fileName" FROM document WHERE id = $1 AND entity_id = $2`, [body.documentId, x.entityId]);
    const row = r.rows[0];
    if (row === undefined) throw notFound();
    const parsed = ReadValues.safeParse(row.read);
    read = parsed.success ? parsed.data : null;
    fileName = row.fileName;
  }
  const documentId = await withTransaction(db, async (c) => {
    const id = file !== undefined && bytes !== null ? await storeDocument(c, ctx.ports, { entityId: x.entityId, file, bytes, source: body.source, read, createdBy: session.personId }) : body.documentId;
    if (id === undefined) throw notFound();
    await pairDocument(c, x, id, session.personId, ctx.ports.clock.now());
    await saveRequirements(c, x, await requirementsOf(c, x));
    return id;
  });
  return { id: documentId, document: { id: documentId, fileName, source: body.file === undefined ? "reused" : body.source }, check: checkOf(read, x) };
}
