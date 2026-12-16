import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { priceBillRows } from "../fx/price-bills.js";
import type { PriceableRow } from "../fx/price-bills.js";
import { partsOf } from "./kit.js";

/**
 * GET /v1/group/payables (getGroupPayables, bill-pay.md 4.12 `tramp only`): what the bills of each entity in scope
 * will ask, per ISO week of their due date, for the next `weeks` weeks (overdue bills count in this week), in euros:
 * a foreign bill at the ECB rate of its date; one with no rate known is left out of the sums and listed in `leftOut`
 * with its own amount (docs/CORE-SEAMS-V2.md "A foreign bill on version 1 screens"). One entity in scope: `shown: false`.
 */
export const GroupQuery = z.object({ weeks: z.coerce.number().int().min(1).max(26).default(8) }).strict();

interface Row extends PriceableRow {
  entity_id: string;
  name: string;
  week: string;
}

export async function getGroupPayables(ctx: UseCaseContext, q: z.infer<typeof GroupQuery>) {
  const { session, sql } = partsOf(ctx);
  if (session.entityIds.length < 2) return { shown: false, entities: [], leftOut: [] };
  const today = ctx.ports.clock.today();
  const raw = await sql<Row>(
    `SELECT b.id, b.entity_id, e.name, to_char(date_trunc('week', greatest(b.due_on, $2::date)), 'YYYY-MM-DD') AS week, b.total_cents::text AS total_cents, b.total_currency,
            b.vat_cents::text AS vat_cents, b.vat_currency, to_char(b.issued_on, 'YYYY-MM-DD') AS issued_on, b.created_at
       FROM bill b JOIN entity e ON e.id = b.entity_id
      WHERE b.entity_id = ANY($1::text[]) AND b.stage IN ('to_approve', 'to_pay') AND b.due_on IS NOT NULL AND b.total_cents IS NOT NULL
        AND b.due_on < date_trunc('week', $2::date) + make_interval(weeks => $3)
      ORDER BY e.name, week, b.id`,
    [session.entityIds, today, q.weeks],
  );
  const { rows, originals } = await priceBillRows(raw);
  const entities = new Map<string, { entityId: string; name: string; weeks: Map<string, { cents: number; bills: number }> }>();
  const leftOut: Array<{ billId: string; entityId: string; week: string; original: unknown }> = [];
  for (const r of rows) {
    if (r.total_cents === null) {
      leftOut.push({ billId: r.id, entityId: r.entity_id, week: r.week, original: originals.get(r.id) ?? null });
      continue;
    }
    const e = entities.get(r.entity_id) ?? { entityId: r.entity_id, name: r.name, weeks: new Map() };
    const w = e.weeks.get(r.week) ?? { cents: 0, bills: 0 };
    e.weeks.set(r.week, { cents: w.cents + Number(r.total_cents), bills: w.bills + 1 });
    entities.set(r.entity_id, e);
  }
  return {
    shown: true, weeks: q.weeks, leftOut,
    entities: [...entities.values()].map((e) => ({ entityId: e.entityId, name: e.name, weeks: [...e.weeks].map(([week, w]) => ({ week, amount: { cents: w.cents, currency: "EUR" }, bills: w.bills })) })),
  };
}
