import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { approveBill } from "../../../usecases/approve-bill.js";
import { APPROVE_MAX_BILLS } from "../constants.js";
import { idOf } from "../input.js";
import { partsOf } from "./kit.js";

/**
 * POST /v1/bills/approve (approveBills): the bulk form of version 1's approve, bill by bill, each with the warnings
 * the person saw. Nobody approves a bill they added (lone mode is the only exception, spine 4): such a bill is
 * refused with "you added it" BEFORE version 1's rule runs. One refusal never stops the others.
 */
const Warning = z.enum(["new_bank_account", "repeated_bill"]);
export const ApproveBillsBody = z
  .object({
    billIds: z.array(idOf("bill")).min(1).max(APPROVE_MAX_BILLS),
    warningsShown: z.record(z.string(), z.array(Warning)).default({}),
  })
  .strict();

type Outcome = { billId: string; approved: true } | { billId: string; approved: false; code: string; message: string };

export async function approveBills(ctx: UseCaseContext, body: z.infer<typeof ApproveBillsBody>) {
  const { session, sql } = partsOf(ctx);
  const results: Outcome[] = [];
  for (const billId of [...new Set(body.billIds)]) {
    const row = (await sql<{ created_by: string | null }>(`SELECT created_by FROM bill WHERE id = $1 AND entity_id = ANY($2::text[])`, [billId, session.entityIds]))[0];
    if (row === undefined) {
      results.push({ billId, approved: false, code: "not_found", message: "no such record" });
      continue;
    }
    if (row.created_by === session.personId && !session.loneMode) {
      results.push({ billId, approved: false, code: "not_allowed", message: "you added it: someone else approves this bill" });
      continue;
    }
    try {
      await approveBill(ctx, { params: { billId }, query: undefined, body: { warningsShown: body.warningsShown[billId] ?? [] } });
      results.push({ billId, approved: true });
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error;
      results.push({ billId, approved: false, code: error.code, message: error.message });
    }
  }
  const first = results.find((r) => r.approved) ?? results[0];
  return { id: first?.billId ?? null, results, approved: results.filter((r) => r.approved).length };
}
