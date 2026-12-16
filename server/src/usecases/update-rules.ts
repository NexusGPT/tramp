import type { EntitiesApi, SettingsApi, SheetLanguage } from "@tramp/contracts";
import type pg from "pg";
import type { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../core/index.js";
import { isAtOrAboveThreshold } from "../domain/approval/index.js";
import { priceBillRows } from "../areas/bills-intake/fx/price-bills.js";
import type { PriceableRow } from "../areas/bills-intake/fx/price-bills.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";

type Rules = z.infer<typeof SettingsApi.Rules>;
type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

interface RulesRow {
  id: string;
  threshold_cents: string;
  remind: number;
  hand_over: number;
  sheet_language: SheetLanguage;
}

/** One entity's rules, tenant-scoped in the query: the caller's organisation AND an entity in their scope. */
const RULES_OF = `
  SELECT id, approval_threshold_cents AS threshold_cents, chase_remind_every_days AS remind,
         chase_hand_over_after_days AS hand_over, sheet_language
  FROM entity WHERE id = $1 AND organisation_id = $2 AND id = ANY($3::text[])`;

/** Absent field = unchanged (COALESCE keeps the stored value for a null parameter). */
const UPDATE_RULES = `
  UPDATE entity SET
    approval_threshold_cents = COALESCE($4::bigint, approval_threshold_cents),
    chase_remind_every_days = COALESCE($5::int, chase_remind_every_days),
    chase_hand_over_after_days = COALESCE($6::int, chase_hand_over_after_days),
    sheet_language = COALESCE($7::text, sheet_language)
  WHERE id = $1 AND organisation_id = $2 AND id = ANY($3::text[])
  RETURNING id, approval_threshold_cents AS threshold_cents, chase_remind_every_days AS remind,
            chase_hand_over_after_days AS hand_over, sheet_language`;

/**
 * Bills waiting at step 2: step 1 given (a live approval), no step 2 yet. Under a raised threshold some no longer
 * need step 2 (docs/CONTRACT.md "## Approval: rules added in the second pass").
 */
const WAITING_AT_STEP_2 = `
  SELECT b.id, b.total_cents::text AS total_cents, b.total_currency, b.vat_cents::text AS vat_cents, b.vat_currency, to_char(b.issued_on, 'YYYY-MM-DD') AS issued_on, b.created_at FROM bill b
  WHERE b.entity_id = $1 AND b.entity_id = ANY($2::text[]) AND b.stage = 'to_approve'
    AND EXISTS (SELECT 1 FROM approval a WHERE a.bill_id = b.id AND a.step = 1 AND a.verdict = 'approved' AND NOT a.reset)
    AND NOT EXISTS (SELECT 1 FROM approval a WHERE a.bill_id = b.id AND a.step = 2 AND NOT a.reset)
  FOR UPDATE OF b`;

function rulesOf(row: RulesRow, session: Session): Rules {
  return {
    entityId: row.id,
    approvalThreshold: { cents: Number(row.threshold_cents), currency: "EUR" },
    remindEveryDays: row.remind,
    handOverAfterDays: row.hand_over,
    loneMode: session.loneMode,
    sheetLanguage: row.sheet_language,
  };
}

async function readRow(q: Queryable, session: Session, entityId: string, lock = false): Promise<RulesRow> {
  const row = (await q.query<RulesRow>(lock ? `${RULES_OF} FOR UPDATE` : RULES_OF, [entityId, session.organisationId, session.entityIds])).rows[0];
  if (!row) throw notFound();
  return row;
}

/** Moves to to_pay each bill whose step 1 is given and whose total is now under the threshold. Returns their ids. */
async function releaseStep2(q: Queryable, session: Session, entityId: string, thresholdCents: number): Promise<string[]> {
  // The threshold compares euro values: a foreign bill at the ECB rate of its date; one with no rate is not released.
  const waiting = (await priceBillRows((await q.query<PriceableRow>(WAITING_AT_STEP_2, [entityId, session.entityIds])).rows)).rows;
  const threshold = { cents: thresholdCents, currency: "EUR" as const };
  const released = waiting.filter((b) => b.total_cents !== null && !isAtOrAboveThreshold({ cents: Number(b.total_cents), currency: "EUR" }, threshold)).map((b) => b.id);
  if (released.length > 0) {
    await q.query(`UPDATE bill SET stage = 'to_pay' WHERE id = ANY($1::text[]) AND entity_id = $2 AND stage = 'to_approve'`, [released, entityId]);
  }
  return released;
}

/** GET /v1/entities/{entityId}/rules: An entity's approval threshold and chase rhythm. */
export async function getRules(ctx: UseCaseContext, input: RouteInput<z.infer<typeof EntitiesApi.EntityParams>, undefined, undefined>): Promise<Rules> {
  const session = sessionOf(ctx);
  return rulesOf(await readRow(dbOf(ctx).pool, session, input.params.entityId), session);
}

/**
 * PUT /v1/entities/{entityId}/rules: Change an entity's rules. Absent field = unchanged. One transaction: the rules
 * and the bills a raised threshold releases change together. Only a finance lead, or the lone approver, gets here
 * (route action change_rules, checked by server-core before this runs).
 */
export async function updateRules(ctx: UseCaseContext, input: RouteInput<z.infer<typeof EntitiesApi.EntityParams>, undefined, z.infer<typeof SettingsApi.UpdateRulesBody>>): Promise<Rules> {
  const session = sessionOf(ctx);
  const { entityId } = input.params;
  const b = input.body;
  return withTransaction(dbOf(ctx), async (client) => {
    const before = await readRow(client, session, entityId, true);
    const after = (
      await client.query<RulesRow>(UPDATE_RULES, [
        entityId,
        session.organisationId,
        session.entityIds,
        b.approvalThreshold?.cents ?? null,
        b.remindEveryDays ?? null,
        b.handOverAfterDays ?? null,
        b.sheetLanguage ?? null,
      ])
    ).rows[0];
    if (!after) throw notFound();
    if (Number(after.threshold_cents) !== Number(before.threshold_cents)) await releaseStep2(client, session, entityId, Number(after.threshold_cents));
    return rulesOf(after, session);
  });
}
