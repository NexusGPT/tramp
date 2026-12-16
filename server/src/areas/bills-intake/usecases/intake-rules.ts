import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { idOf, Words } from "../input.js";
import { newV2Id } from "../store.js";
import { partsOf } from "./kit.js";

/**
 * POST and DELETE /v1/bill-intake/rules (addIntakeRule, removeIntakeRule): `intake_rule` (bill-pay.md:402). A rule of
 * scope `supplier` names a supplier of the organisation; one of scope `general` names none.
 */
export const AddRuleBody = z
  .object({
    kind: z.enum(["intake", "reply"]),
    scope: z.enum(["general", "supplier"]),
    supplierId: idOf("sup").optional(),
    condition: Words(500),
    action: z.enum(["skip", "read", "draft_reply"]),
    position: z.number().int().min(0).max(1000).optional(),
  })
  .strict()
  .refine((b) => (b.scope === "supplier") === (b.supplierId !== undefined), { message: "a supplier rule names its supplier; a general rule names none", path: ["supplierId"] });
export const RemoveRuleQuery = z.object({ ruleId: idOf("inr") }).strict();

const VIEW = `id, kind, scope, supplier_id AS "supplierId", condition, action, position`;

export async function addIntakeRule(ctx: UseCaseContext, body: z.infer<typeof AddRuleBody>) {
  const { session, sql } = partsOf(ctx);
  const position = body.position ?? Number((await sql<{ n: number }>(`SELECT count(*)::int AS n FROM intake_rule WHERE organisation_id = $1`, [session.organisationId]))[0]?.n ?? 0);
  const rows = await sql(
    `INSERT INTO intake_rule (id, organisation_id, kind, scope, supplier_id, condition, action, position) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${VIEW}`,
    [newV2Id("inr"), session.organisationId, body.kind, body.scope, body.supplierId ?? null, body.condition, body.action, position],
  );
  return rows[0];
}

export async function removeIntakeRule(ctx: UseCaseContext, q: z.infer<typeof RemoveRuleQuery>) {
  const { session, sql } = partsOf(ctx);
  const rows = await sql(`DELETE FROM intake_rule WHERE id = $1 AND organisation_id = $2 RETURNING ${VIEW}`, [q.ruleId, session.organisationId]);
  if (rows[0] === undefined) throw notFound();
  return { ...rows[0], removed: true };
}
