import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { peopleByEmail, upsertInboundUsage } from "../adapters/ai-usage-inbound-store.js";
import { randomBody } from "../../../core/ids.js";

const Count = z.number().int().min(0).max(1e15).default(0);
export const PostAiUsageBody = z
  .object({
    rows: z.array(z.object({
      usageDate: z.iso.date(), providerUserEmail: z.email().optional(), model: z.string().min(1).max(200).optional(), product: z.string().max(60).optional(),
      configuration: z.string().max(200).optional(), inputTokens: Count, cachedInputTokens: Count, outputTokens: Count, webSearchRequests: Count,
      cost: z.object({ cents: z.number().int().min(0), currency: z.enum(["EUR", "USD", "GBP", "CHF", "JPY", "SEK", "DKK", "PLN", "CZK", "HUF", "RON", "BGN"]) }).strict().optional(),
    }).strict()).min(1).max(1000),
  })
  .strict();

/**
 * POST /v1/ai-usage/unified (postAiUsage, DEV-27): an AI platform posts usage with a developer token holding
 * `ai_usage:write` (the core's token check). Rows are written to ai-cost.md's `ai_usage` with `source` = `inbound` and
 * the posting token's id; a person is matched by email in the organisation. A row with no model and no cost answers
 * `invalid` and NOTHING is written (all rows or none). A session call (no token) is refused: the row must name its token.
 */
export async function postAiUsage(ctx: UseCaseContext, tokenId: string | null, body: z.infer<typeof PostAiUsageBody>): Promise<{ written: number }> {
  if (tokenId === null) throw new ApiFailure("not_allowed", "usage is posted with a developer token holding ai_usage:write");
  const problems = body.rows.flatMap((r, i) => (r.model === undefined && r.cost === undefined ? [{ path: `/rows/${i}`, problem: "a row names its model or its cost" }] : []));
  if (problems.length > 0) throw new ApiFailure("invalid", "the usage rows do not hold", { fields: problems });
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    const people = await peopleByEmail(client, session.organisationId, body.rows.flatMap((r) => (r.providerUserEmail ? [r.providerUserEmail] : [])));
    for (const r of body.rows) {
      await upsertInboundUsage(client, {
        id: `aiu_${randomBody(20)}`, organisationId: session.organisationId, usageDate: r.usageDate, providerUserEmail: r.providerUserEmail ?? null,
        personId: r.providerUserEmail ? (people.get(r.providerUserEmail.toLowerCase()) ?? null) : null, model: r.model ?? null, product: r.product ?? null,
        configuration: r.configuration ?? null, inputTokens: r.inputTokens, cachedInputTokens: r.cachedInputTokens, outputTokens: r.outputTokens,
        webSearchRequests: r.webSearchRequests, cost: r.cost ?? null, devTokenId: tokenId,
      });
    }
    return { written: body.rows.length };
  });
}
