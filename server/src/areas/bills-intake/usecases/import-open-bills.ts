import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { partsOf } from "./kit.js";

/**
 * POST /v1/bills/sync-imports (importOpenBills, BILL-17): open bills under ACCOUNTING_IMPORT_MAX_AGE_DAYS read through
 * the accounting port of accounting-sync.md. That port (svc-sync) offers only `queue` today: reading open bills from
 * the accounting software is a seam it does not have, so after the checks the request answers 501 naming it.
 */
export const ImportOpenBody = z.object({ connectionId: z.string() }).strict();

export async function importOpenBills(ctx: UseCaseContext, body: z.infer<typeof ImportOpenBody>) {
  const { session, sql } = partsOf(ctx);
  const found = await sql<{ kind: string }>(`SELECT kind FROM connection WHERE id = $1 AND entity_id = ANY($2::text[])`, [body.connectionId, session.entityIds]);
  if (found[0] === undefined) throw new ApiFailure("not_found", "no such record");
  throw new ApiFailure("not_built", "the accounting port cannot read open bills yet (accounting-sync.md: a read of open bills next to `queue`, svc-sync)");
}
