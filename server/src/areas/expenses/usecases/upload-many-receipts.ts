import { z } from "zod";
import { appendEvent, dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { FileIn } from "../input.js";
import { matchReceipt } from "../matching.js";
import { missingWords, sendNotice } from "../notices.js";
import type { ExpenseNotice } from "../notices.js";
import { bytesOf, pairDocument, readReceipt, storeDocument } from "../receipts.js";
import { missingOf, requirementsOf, saveRequirements } from "../requirements.js";

export const UploadManyBody = z.object({ files: z.array(FileIn).min(1).max(50) }).strict();

/**
 * POST /v1/expenses/missing/upload (EXP-30, EXP-02): each file is read, matched (matching.ts) and paired with its
 * expense, or kept unmatched for the sender. A receipt that lands on ANOTHER person's expense tells that person by
 * a notice, and the sender's answer says only that it was sent on (EXP-H3: no name, date, amount or id of theirs).
 */
export async function uploadManyReceipts(ctx: UseCaseContext, body: z.infer<typeof UploadManyBody>): Promise<{ items: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const home = [...session.entityIds].sort()[0];
  if (home === undefined) throw new ApiFailure("not_allowed", "this person has no entity to keep receipts in");
  const items: unknown[] = [];
  for (const [i, file] of body.files.entries()) {
    const bytes = bytesOf(file, `body.files.${i}.contentBase64`);
    const read = await readReceipt(ctx.ports, file, bytes);
    const match = await matchReceipt(db.pool, session, read);
    let notice: ExpenseNotice | null = null;
    const documentId = await withTransaction(db, async (c) => {
      const entityId = match?.expense.entityId ?? home;
      const id = await storeDocument(c, ctx.ports, { entityId, file, bytes, source: "upload", read, createdBy: session.personId });
      if (match === null) return id;
      const x = match.expense;
      await pairDocument(c, x, id, null, ctx.ports.clock.now());
      const reqs = await requirementsOf(c, x);
      await saveRequirements(c, x, reqs);
      if (!match.own) {
        notice = {
          organisationId: x.organisationId, entityId: x.entityId, recipientPersonId: x.spenderPersonId, kind: "expense_receipt_received",
          expenseId: x.id, movementId: x.movementId, facts: { missing: missingWords(missingOf(reqs)) }, dedupeKey: `expense:${x.id}:receipt:${id}`,
        };
      }
      return id;
    });
    // after the commit: the notices part reads the expense and its receipt on its own connection
    if (notice !== null) await sendNotice(db.pool, ctx.ports.clock.now(), notice);
    await appendEvent(db, { organisationId: session.organisationId, personId: session.personId, action: "uploadManyReceipts", recordId: documentId, at: ctx.ports.clock.now() });
    if (match === null) items.push({ fileName: file.fileName, outcome: "no_match", label: "no matching expense", expenseId: null });
    else if (match.own) items.push({ fileName: file.fileName, outcome: "matched", label: "Matched", expenseId: match.expense.id });
    else items.push({ fileName: file.fileName, outcome: "sent_on", label: "Sent to the person who paid", expenseId: null });
  }
  return { items };
}
