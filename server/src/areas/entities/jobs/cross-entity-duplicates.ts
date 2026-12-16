import { V2 } from "@tramp/contracts";
import { z } from "zod";
import { appendEvent } from "../../../core/index.js";
import type { JobContext } from "../../../jobs/context.js";
import type { AreaRunTime } from "../../../ports/v2/index.js";
import { CROSS_ENTITY_DUPLICATE_DAYS, crossEntityDuplicates } from "../domain/cross-entity-duplicates.js";
import { hasColumn } from "../columns.js";
import { daysBefore } from "../fx/rates.js";
import { idWith } from "../input.js";

const Mv = z.object({
  id: z.string(), entity_id: z.string(), entity_name: z.string(), organisation_id: z.string(), date: z.string(), direction: z.enum(["out", "in"]),
  cents: z.string().regex(/^\d+$/).transform(Number), currency: V2.CurrencyCode, counterparty: z.string(), counterparty_iban: z.string().nullable(), reference: z.string().nullable(),
});

/**
 * entities.cross_entity_duplicates (ENT-30): one supplier invoice paid by two entities of the group. Found per
 * organisation over the last CROSS_ENTITY_DUPLICATE_DAYS (domain/cross-entity-duplicates.ts), stored as ONE duplicate
 * naming both entities: entity_id is the first payment's entity, second_entity_id the second's (migration 0004 keys
 * each payment to its own entity). A pair already stored, in either order, is not written again: safe to run twice.
 */
export async function runCrossEntityDuplicates(ctx: JobContext, time: AreaRunTime): Promise<{ found: number; stored: number }> {
  const pool = ctx.db.pool;
  const rows = (await pool.query(
    `SELECT m.id, m.entity_id, e.name AS entity_name, e.organisation_id, to_char(m.date, 'YYYY-MM-DD') AS date, m.direction, m.amount_cents::text AS cents,
            m.amount_currency AS currency, m.counterparty, m.counterparty_iban, m.reference
       FROM movement m JOIN entity e ON e.id = m.entity_id WHERE m.direction = 'out' AND m.date >= $1::date ORDER BY e.organisation_id, m.date, m.id`,
    [daysBefore(time.today, CROSS_ENTITY_DUPLICATE_DAYS)],
  )).rows.map((r) => Mv.parse(r));
  const byOrg = new Map<string, typeof rows>();
  for (const r of rows) byOrg.set(r.organisation_id, [...(byOrg.get(r.organisation_id) ?? []), r]);
  const canStore = await hasColumn(pool, "duplicate", "second_entity_id");
  let found = 0;
  let stored = 0;
  for (const [organisationId, mvs] of byOrg) {
    const pairs = crossEntityDuplicates(mvs.map((m) => ({
      id: m.id, entityId: m.entity_id, entityName: m.entity_name, date: m.date, direction: m.direction, amount: { cents: m.cents, currency: m.currency },
      counterparty: m.counterparty, counterpartyIban: m.counterparty_iban, reference: m.reference,
    })));
    found += pairs.length;
    for (const p of pairs) {
      if (!canStore) {
        ctx.log("warn", "entities.cross_entity_duplicates.not_stored", { organisationId, movementIds: p.movementIds, why: "duplicate.second_entity_id is missing (database before 0004)" });
        continue;
      }
      const exists = await pool.query(`SELECT 1 FROM duplicate WHERE first_movement_id = ANY($1::text[]) AND second_movement_id = ANY($1::text[])`, [p.movementIds]);
      if (exists.rowCount !== 0) continue;
      const id = idWith("dup");
      try {
        await pool.query(`INSERT INTO duplicate (id, entity_id, first_movement_id, second_movement_id, shared_fields, second_entity_id) VALUES ($1, $2, $3, $4, $5::text[], $6)`, [
          id, p.entityIds[0], p.movementIds[0], p.movementIds[1], p.sharedFields, p.entityIds[1],
        ]);
      } catch (e) {
        ctx.log("error", "entities.cross_entity_duplicates.insert_failed", { organisationId, movementIds: p.movementIds, error: e instanceof Error ? e.message : String(e) });
        continue;
      }
      stored += 1;
      await appendEvent(ctx.db, { organisationId, personId: null, action: "job.entities.cross_entity_duplicates", recordId: id, at: time.now, detail: { entities: p.entityNames.join(" and ") } });
    }
  }
  ctx.log("info", "entities.cross_entity_duplicates", { found, stored });
  return { found, stored };
}
