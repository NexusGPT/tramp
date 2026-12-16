import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { ctxOf, dbOf, sessionOf } from "../../../core/index.js";
import type { RouteHandler, UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { FileIn, bodyOf, idOf, paramOf, queryOf } from "../input.js";
import { loadExpense } from "../load.js";
import { addExpenseReceipt } from "../usecases/add-expense-receipt.js";
import { getExpense } from "../usecases/get-expense.js";
import { ListQuery, listExpenses } from "../usecases/list-expenses.js";
import { OptOutBody, addOptOut, listOptOuts, removeOptOutByEmail } from "../usecases/opt-outs.js";
import { updateExpense } from "../usecases/update-expense.js";
import { uploadManyReceipts } from "../usecases/upload-many-receipts.js";

/**
 * The developer interface of expenses (EXP-51): `dev_token` routes. A developer token is proven by its part's
 * authenticator in the core (DEV-07), which runs the call as the person the token acts for, its scope check, then this
 * file's scope resolvers and the route's right. A bearer value no authenticator owns reaches here with no session and
 * answers 401 signed_out. Each route is the session route's use case: the same reach, the same rules.
 */
function asToken(work: (ctx: UseCaseContext, q: FastifyRequest) => Promise<unknown>, status = 200): RouteHandler {
  return async (q, reply) => {
    const ctx = ctxOf(q);
    if (ctx.session === null) throw new ApiFailure("signed_out", "a developer token is needed: Authorization: Bearer <token>");
    const out = await work(ctx, q);
    reply.code(status);
    return out;
  };
}
const MemoBody = z.object({ memo: z.string().max(1000).nullable() }).strict();
const ReceiptBody = z.object({ file: FileIn, expenseId: idOf("exp").optional(), idempotencyKey: z.string().min(8).max(100).optional() }).strict();

export const developerHandlers: Record<string, RouteHandler> = {
  "GET /dev/v1/expenses": asToken((ctx, q) => listExpenses(ctx, queryOf(q, ListQuery))),
  "GET /dev/v1/expenses/{id}": asToken((ctx, q) => getExpense(ctx, paramOf(q, "id"))),
  "GET /dev/v1/memos/{expenseId}": asToken(async (ctx, q) => {
    const x = await loadExpense(dbOf(ctx).pool, sessionOf(ctx), paramOf(q, "expenseId"));
    return { expenseId: x.id, memo: x.memo, memoSource: x.memoSource };
  }),
  "POST /dev/v1/memos/{expenseId}": asToken(async (ctx, q) => {
    const out = await updateExpense(ctx, paramOf(q, "expenseId"), bodyOf(q, MemoBody));
    return { expenseId: out.id, memo: out.memo, memoSource: out.memoSource };
  }),
  "GET /dev/v1/receipt-opt-outs": asToken((ctx) => listOptOuts(ctx)),
  "POST /dev/v1/receipt-opt-outs": asToken((ctx, q) => addOptOut(ctx, bodyOf(q, OptOutBody)), 201),
  "DELETE /dev/v1/receipt-opt-outs": asToken((ctx, q) => removeOptOutByEmail(ctx, queryOf(q, OptOutBody))),
  "GET /dev/v1/receipts": asToken(async (ctx, q) => {
    const list = await listExpenses(ctx, queryOf(q, ListQuery));
    return { items: list.items, nextCursor: list.nextCursor };
  }),
  "POST /dev/v1/receipts": asToken(async (ctx, q) => {
    const body = bodyOf(q, ReceiptBody);
    if (body.expenseId !== undefined) return addExpenseReceipt(ctx, body.expenseId, { file: body.file, source: "upload" });
    return uploadManyReceipts(ctx, { files: [body.file] });
  }, 201),
};
