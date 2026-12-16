import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { recordId } from "../ids.js";
import { loadVersion, passagesOf, versionView } from "../policy-store.js";
import { RulesIn } from "../rules.js";

export const DraftBody = z.object({ rules: RulesIn, text: z.string().max(100_000).nullable().default(null), notes: z.string().max(100_000).nullable().default(null) }).strict();

/**
 * PUT /v1/entities/{entityId}/expense-policy/draft (EXP-45): the admin writes the next version. The draft replaces
 * the open draft whole (rules and passages); it changes no verdict until Publish. Its number is the next one.
 */
export async function saveExpensePolicyDraft(ctx: UseCaseContext, entityId: string, body: z.infer<typeof DraftBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const draft = await withTransaction(db, async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('expense-policy:' || $1))`, [entityId]);
    const open = await loadVersion(c, session.organisationId, entityId, "draft");
    let id = open?.id;
    if (id === undefined) {
      id = recordId("policy_version");
      await c.query(
        `INSERT INTO policy_version (id, organisation_id, entity_id, number, state)
         SELECT $1, $2, $3, coalesce(max(number), 0) + 1, 'draft' FROM policy_version WHERE organisation_id = $2 AND entity_id = $3`,
        [id, session.organisationId, entityId],
      );
    }
    await c.query(`DELETE FROM policy_rule WHERE policy_version_id = $1`, [id]);
    await c.query(`DELETE FROM policy_passage WHERE policy_version_id = $1`, [id]);
    for (const r of body.rules) {
      await c.query(
        `INSERT INTO policy_rule (id, organisation_id, entity_id, policy_version_id, applies_to, kind, sentence, conditions, audience, effect, outcome, notify_person_id, from_template, changed, written_by_area)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12, false, true, 'expenses')`,
        [recordId("policy_rule"), session.organisationId, entityId, id, r.appliesTo, r.kind, r.sentence, JSON.stringify(r.conditions), r.audience ? JSON.stringify(r.audience) : null, JSON.stringify(r.effect), r.outcome ?? null, r.notifyPersonId ?? null],
      );
    }
    const passages = passagesOf(body.text, "employees", 0);
    for (const p of [...passages, ...passagesOf(body.notes, "reviewers", passages.length)]) {
      await c.query(
        `INSERT INTO policy_passage (id, organisation_id, entity_id, policy_version_id, number, text, audience, position) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [recordId("policy_passage"), session.organisationId, entityId, id, p.number, p.text, p.audience, p.position],
      );
    }
    return loadVersion(c, session.organisationId, entityId, "draft");
  });
  return { id: draft?.id ?? null, draftNumber: draft?.number ?? null, draft: versionView(draft, true) };
}
