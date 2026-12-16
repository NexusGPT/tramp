import { addDays } from "../../../domain/chase/index.js";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { FETCH_LOOKBACK_DAYS, FETCH_TASKS_MAX } from "../constants.js";
import { intakeSql } from "../store.js";
import { OWN_OPEN_PAYMENTS, merchantOf, requireFetchOn } from "./fetch-gate.js";

/**
 * GET /v1/extension/fetch-tasks (EXT-09): at most FETCH_TASKS_MAX of this person's own card payments (the spender of
 * their expense) of the last FETCH_LOOKBACK_DAYS, still without a pair, at a supported merchant. `not_allowed` while
 * fetching is off (the default, Q2).
 */
export async function listFetchTasks(ctx: UseCaseContext) {
  const session = sessionOf(ctx);
  const sql = intakeSql(dbOf(ctx).pool);
  await requireFetchOn(sql, session);
  const since = addDays(ctx.ports.clock.today(), -FETCH_LOOKBACK_DAYS);
  const rows = await sql<{ movement_id: string; date: string; cents: string; counterparty: string }>(`${OWN_OPEN_PAYMENTS} AND m.date >= $4::date ORDER BY m.date DESC, m.id`, [
    session.organisationId,
    session.personId,
    session.entityIds,
    since,
  ]);
  const items = rows
    .map((r) => ({ movementId: r.movement_id, merchantKey: merchantOf(r.counterparty), date: r.date, amount: { cents: Number(r.cents), currency: "EUR" } }))
    .filter((t) => t.merchantKey !== null)
    .slice(0, FETCH_TASKS_MAX);
  return { items };
}
