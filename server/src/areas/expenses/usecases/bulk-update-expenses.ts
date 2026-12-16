import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { idOf } from "../input.js";
import { requireVisible } from "../load.js";
import { updateExpense } from "./update-expense.js";

export const BulkBody = z
  .object({ expenseIds: z.array(idOf("exp")).min(1).max(200), memo: z.string().max(1000).nullable().optional(), attendeeIds: z.array(idOf("att")).max(100).optional() })
  .strict()
  .refine((b) => b.memo !== undefined || b.attendeeIds !== undefined, { message: "send at least one shared field" });

/** PATCH /v1/expenses: the same memo or attendees on many expenses; each row is saved or refused with its reason. */
export async function bulkUpdateExpenses(ctx: UseCaseContext, body: z.infer<typeof BulkBody>): Promise<{ items: unknown[] }> {
  await requireVisible(dbOf(ctx).pool, sessionOf(ctx), body.expenseIds);
  const items: unknown[] = [];
  for (const id of [...new Set(body.expenseIds)]) {
    try {
      await updateExpense(ctx, id, { memo: body.memo, attendeeIds: body.attendeeIds });
      items.push({ expenseId: id, outcome: "saved" });
    } catch (error) {
      if (!(error instanceof ApiFailure) || error.code === "internal" || error.code === "not_built") throw error;
      items.push({ expenseId: id, outcome: "refused", code: error.code, reason: error.message });
    }
  }
  return { items };
}
