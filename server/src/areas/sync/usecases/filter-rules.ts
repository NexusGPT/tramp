import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newIdOf } from "../adapters/db.js";
import { parse } from "./parse.js";

/** docs/spec/accounting-sync.md section 7 FILTER_RULES_MAX: "Filter rules come 1 to 1,000 per batch." */
export const FILTER_RULES_MAX = 1000;

/** One rule of the coding area's store field_filter (SYNC-32): which options of a field show, in order. */
export interface FilterRule {
  id: string;
  targetFieldId: string | null;
  orderedSteps: unknown;
  includeNone: boolean;
  state: string;
}

const Rule = z.object({ targetFieldId: z.string().regex(/^af_[0-9a-z]{6,40}$/), orderedSteps: z.array(z.unknown()).max(200), includeNone: z.boolean() }).strict();
export const CreateRulesBody = z.object({ rules: z.array(Rule).min(1).max(FILTER_RULES_MAX) }).strict();
export const DeleteRulesBody = z.object({ ids: z.array(z.string()).min(1).max(FILTER_RULES_MAX) }).strict();

function ruleOf(r: Record<string, unknown>): FilterRule {
  let steps: unknown = r.ordered_steps;
  try {
    steps = typeof r.ordered_steps === "string" ? JSON.parse(r.ordered_steps) : r.ordered_steps;
  } catch {
    // a value written by another part as plain text stays text
  }
  return { id: String(r.id), targetFieldId: (r.target_field_id as string | null) ?? null, orderedSteps: steps, includeNone: r.include_none === "true", state: String(r.state) };
}

export async function listFieldOptionFilterRules(ctx: UseCaseContext): Promise<{ items: FilterRule[] }> {
  const session = sessionOf(ctx);
  const r = await dbOf(ctx).pool.query(`SELECT * FROM field_filter WHERE organisation_id = $1 ORDER BY id`, [session.organisationId]);
  return { items: r.rows.map(ruleOf) };
}

/** Stores 1 to 1,000 rules at once, all or nothing (`invalid` names the rule). */
export async function createFieldOptionFilterRules(ctx: UseCaseContext, rawBody: unknown): Promise<{ id: string; stored: number; ids: string[] }> {
  const session = sessionOf(ctx);
  const body = parse(CreateRulesBody, rawBody);
  const ids = body.rules.map(() => newIdOf("aff"));
  await withTransaction(dbOf(ctx), async (tx) => {
    // Each rule targets a field of the caller's organisation: one field of another organisation answers 404, nothing stored.
    const fields = [...new Set(body.rules.map((r) => r.targetFieldId))];
    const mine = await tx.query(`SELECT id FROM accounting_field WHERE organisation_id = $1 AND id = ANY($2::text[])`, [session.organisationId, fields]);
    if ((mine.rowCount ?? 0) !== fields.length) throw new ApiFailure("not_found", "no such record");
    for (const [i, rule] of body.rules.entries()) {
      await tx.query(`INSERT INTO field_filter (id, organisation_id, target_field_id, ordered_steps, include_none, state) VALUES ($1, $2, $3, $4, $5, 'published')`, [
        ids[i],
        session.organisationId,
        rule.targetFieldId,
        JSON.stringify(rule.orderedSteps),
        String(rule.includeNone),
      ]);
    }
  });
  return { id: ids[0]!, stored: ids.length, ids };
}

/** Deletes rules of the caller's organisation, all or nothing. */
export async function deleteFieldOptionFilterRules(ctx: UseCaseContext, rawBody: unknown): Promise<{ id: string; deleted: number }> {
  const session = sessionOf(ctx);
  const body = parse(DeleteRulesBody, rawBody);
  const ids = [...new Set(body.ids)];
  return withTransaction(dbOf(ctx), async (tx) => {
    // One id that is not a rule of the caller's organisation: 404 and nothing deleted (never a silent partial delete).
    const mine = await tx.query(`SELECT id FROM field_filter WHERE organisation_id = $1 AND id = ANY($2::text[]) FOR UPDATE`, [session.organisationId, ids]);
    if ((mine.rowCount ?? 0) !== ids.length) throw new ApiFailure("not_found", "no such record");
    const r = await tx.query(`DELETE FROM field_filter WHERE organisation_id = $1 AND id = ANY($2::text[])`, [session.organisationId, ids]);
    return { id: ids[0]!, deleted: r.rowCount ?? 0 };
  });
}
