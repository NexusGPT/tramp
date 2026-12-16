import { ctxOf } from "../../../core/index.js";
import type { RouteHandler } from "../../../ports/index.js";
import { bodyOf, paramOf } from "../input.js";
import { ReceiptBody, addExpenseReceipt } from "../usecases/add-expense-receipt.js";
import { StructuredBody, addStructuredFile } from "../usecases/add-structured-file.js";
import { deleteExpenseReceipt } from "../usecases/delete-expense-receipt.js";
import { DeclarationBody, signDeclaration } from "../usecases/sign-declaration.js";
import { UploadManyBody, uploadManyReceipts } from "../usecases/upload-many-receipts.js";

const E = "expenseId";

/** Receipts, declarations and the structured file of an expense (EXP-02, 09, 10, 29, 30). */
export const receiptHandlers: Record<string, RouteHandler> = {
  "POST /v1/expenses/missing/upload": async (q, reply) => {
    const out = await uploadManyReceipts(ctxOf(q), bodyOf(q, UploadManyBody));
    reply.code(201);
    return out;
  },
  "POST /v1/expenses/{expenseId}/receipts": async (q, reply) => {
    const out = await addExpenseReceipt(ctxOf(q), paramOf(q, E), bodyOf(q, ReceiptBody));
    reply.code(201);
    return out;
  },
  "DELETE /v1/expenses/{expenseId}/receipts/{documentId}": async (q) => deleteExpenseReceipt(ctxOf(q), paramOf(q, E), paramOf(q, "documentId")),
  "POST /v1/expenses/{expenseId}/declaration": async (q) => signDeclaration(ctxOf(q), paramOf(q, E), bodyOf(q, DeclarationBody)),
  "POST /v1/expenses/{expenseId}/structured-file": async (q, reply) => {
    const out = await addStructuredFile(ctxOf(q), paramOf(q, E), bodyOf(q, StructuredBody));
    reply.code(201);
    return out;
  },
};
