import type pg from "pg";

/**
 * Inbound AI usage rows (DEV-27) in ai-cost.md's `ai_usage` table (5.3): `source` = `inbound`, `dev_token_id` = the
 * posting token, no connection. ai-cost owns the table and its import; this part writes only `inbound` rows, through
 * this one file. A row repeated replaces the stored one (the table's unique key: an import never adds a copy).
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

export interface InboundUsage {
  id: string; organisationId: string; usageDate: string; providerUserEmail: string | null; personId: string | null; model: string | null;
  product: string | null; configuration: string | null; inputTokens: number; cachedInputTokens: number; outputTokens: number;
  webSearchRequests: number; cost: { cents: number; currency: string } | null; devTokenId: string;
}

export async function upsertInboundUsage(db: Db, u: InboundUsage): Promise<void> {
  await db.query(
    `INSERT INTO ai_usage (id, organisation_id, usage_date, provider_user_email, person_id, model, product, configuration, input_tokens,
       cached_input_tokens, output_tokens, web_search_requests, cost_cents, cost_currency, cost_source, source, dev_token_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'inbound',$16)
     ON CONFLICT ON CONSTRAINT ai_usage_import_row_key DO UPDATE SET input_tokens = EXCLUDED.input_tokens,
       cached_input_tokens = EXCLUDED.cached_input_tokens, output_tokens = EXCLUDED.output_tokens, web_search_requests = EXCLUDED.web_search_requests,
       cost_cents = EXCLUDED.cost_cents, cost_currency = EXCLUDED.cost_currency, cost_source = EXCLUDED.cost_source, dev_token_id = EXCLUDED.dev_token_id
     WHERE ai_usage.organisation_id = EXCLUDED.organisation_id AND ai_usage.source = 'inbound'`,
    [u.id, u.organisationId, u.usageDate, u.providerUserEmail, u.personId, u.model, u.product, u.configuration, u.inputTokens, u.cachedInputTokens,
      u.outputTokens, u.webSearchRequests, u.cost?.cents ?? null, u.cost?.currency ?? null, u.cost === null ? "estimated" : "provider", u.devTokenId],
  );
}

/** The organisation's person of each email (lowercase), for matching usage rows to people. */
export async function peopleByEmail(db: Db, organisationId: string, emails: readonly string[]): Promise<Map<string, string>> {
  if (emails.length === 0) return new Map();
  const res = await db.query<{ id: string; email: string }>(`SELECT id, lower(email) AS email FROM person WHERE organisation_id = $1 AND lower(email) = ANY($2::text[])`, [
    organisationId, emails.map((e) => e.toLowerCase()),
  ]);
  return new Map(res.rows.map((r) => [r.email, r.id]));
}
