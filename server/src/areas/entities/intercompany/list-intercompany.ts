import { IsoMonth, V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { REPORTING_CURRENCY } from "../columns.js";
import { groupTotal } from "../domain/group-total.js";
import { parseInput } from "../input.js";
import { daysBefore, ratesBetween } from "../fx/rates.js";

const Query = z.object({ month: IsoMonth }).strict();

/**
 * Movements between two entities of the group in one month: an entity's movement whose counterparty IBAN is an
 * account of another entity of the organisation. Both entities must be in the caller's scope (as for a cross-entity
 * duplicate). Every query is filtered on the organisation and on the session's entities.
 */
const SQL = `SELECT m.id, m.entity_id, e.name AS entity_name, o.id AS other_id, o.name AS other_name, to_char(m.date, 'YYYY-MM-DD') AS date,
    m.direction, m.amount_cents::text AS cents, m.amount_currency AS currency, m.counterparty
  FROM movement m JOIN entity e ON e.id = m.entity_id
  JOIN entity o ON o.organisation_id = e.organisation_id AND o.id <> e.id
   AND EXISTS (SELECT 1 FROM jsonb_array_elements(o.bank_accounts) a WHERE upper(replace(a->>'iban', ' ', '')) = upper(replace(coalesce(m.counterparty_iban, ''), ' ', '')))
  WHERE e.organisation_id = $1 AND m.entity_id = ANY($2::text[]) AND o.id = ANY($2::text[])
    AND m.date >= ($3 || '-01')::date AND m.date < (($3 || '-01')::date + interval '1 month')
  ORDER BY m.date, m.id`;

const Row = z.object({
  id: z.string(), entity_id: z.string(), entity_name: z.string(), other_id: z.string(), other_name: z.string(), date: z.string(),
  direction: z.enum(["out", "in"]), cents: z.string().regex(/^\d+$/).transform(Number), currency: z.string(), counterparty: z.string(),
});

/** GET /v1/intercompany (listIntercompany): per pair of entities, the count, totals per currency and in the reporting currency. */
export async function listIntercompany(ctx: UseCaseContext, query: unknown) {
  const { month } = parseInput(Query, query);
  const session = sessionOf(ctx);
  const pool = dbOf(ctx).pool;
  const reporting = (await pool.query<{ c: string }>(`SELECT reporting_currency AS c FROM organisation WHERE id = $1`, [session.organisationId])).rows[0]?.c ?? REPORTING_CURRENCY;
  const to = V2.CurrencyCode.parse(reporting);
  const rows = (await pool.query(SQL, [session.organisationId, session.entityIds, month])).rows.map((r) => Row.parse(r));
  const currencies = [...new Set(rows.map((r) => r.currency).concat(to))];
  const [year, monthNo] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year ?? 0, monthNo ?? 1, 0)).toISOString().slice(0, 10);
  const rates = await ratesBetween(pool, currencies, daysBefore(`${month}-01`, V2.FX_RATE_LOOKBACK_DAYS), lastDay);
  const pairs = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = [r.entity_id, r.other_id].sort().join("|");
    pairs.set(key, [...(pairs.get(key) ?? []), r]);
  }
  return {
    month,
    reportingCurrency: to,
    pairs: [...pairs.entries()].map(([key, items]) => {
      const ids = key.split("|");
      const names = ids.map((id) => items.find((i) => i.entity_id === id)?.entity_name ?? items.find((i) => i.other_id === id)?.other_name ?? id);
      const perCurrency = new Map<string, number>();
      for (const i of items) perCurrency.set(i.currency, (perCurrency.get(i.currency) ?? 0) + i.cents);
      let total: ReturnType<typeof groupTotal> | null = null;
      try {
        total = groupTotal(items.map((i) => ({ money: V2.Money.parse({ cents: i.cents, currency: i.currency }), date: i.date })), to, rates);
      } catch {
        total = null;
      }
      return {
        entityIds: ids, entityNames: names, count: items.length,
        totals: [...perCurrency.entries()].map(([currency, cents]) => ({ cents, currency })),
        total: total?.total ?? null, note: total === null ? "rate unavailable" : total.note, rateIds: total?.rateIds ?? [],
        movements: items.map((i) => ({ id: i.id, entityId: i.entity_id, date: i.date, direction: i.direction, amount: { cents: i.cents, currency: i.currency }, counterparty: i.counterparty })),
      };
    }),
  };
}
