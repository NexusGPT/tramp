import type { CoreDatabase } from "../../../core/index.js";
import type { PaymentFacts } from "../domain/found-details.js";
import type { ReadPaymentFacts } from "../ports.js";

/** The organisation of this copy (one organisation per copy, registry 5); null before sign-up. */
export async function organisationName(db: CoreDatabase): Promise<string | null> {
  const r = await db.pool.query<{ name: string }>("SELECT name FROM organisation ORDER BY created_at, id LIMIT 1");
  return r.rows[0]?.name ?? null;
}

const DAY = (c: string) => `to_char(${c}, 'YYYY-MM-DD')`;
/** A movement or a bill the phone searched, read only inside the caller's entities. */
const PAYMENT_SQL: Record<string, string> = {
  movement: `SELECT m.entity_id, m.amount_cents, m.counterparty AS supplier, ${DAY("m.date")} AS day, m.reference, m.counterparty_iban AS iban
    FROM movement m WHERE m.id = $1 AND m.entity_id = ANY($2)`,
  bill: `SELECT b.entity_id, b.total_cents AS amount_cents, s.name AS supplier, ${DAY("b.issued_on")} AS day, b.reference, b.iban
    FROM bill b JOIN supplier s ON s.id = b.supplier_id WHERE b.id = $1 AND b.entity_id = ANY($2)`,
  expense: `SELECT m.entity_id, m.amount_cents, m.counterparty AS supplier, ${DAY("m.date")} AS day, m.reference, m.counterparty_iban AS iban
    FROM expense x JOIN movement m ON m.id = x.movement_id WHERE x.id = $1 AND m.entity_id = ANY($2)`,
};
type PaymentRow = { entity_id: string; amount_cents: string; supplier: string | null; day: string; reference: string | null; iban: string | null };

export function pgPaymentFacts(db: CoreDatabase): ReadPaymentFacts {
  return {
    execute: async ({ subjectType, subjectId, entityIds }) => {
      const sql = PAYMENT_SQL[subjectType];
      if (sql === undefined || entityIds.length === 0) return null;
      const r = (await db.pool.query<PaymentRow>(sql, [subjectId, [...entityIds]])).rows[0];
      if (r === undefined) return null;
      const facts: PaymentFacts = { amountCents: Number(r.amount_cents), supplierName: r.supplier, date: r.day, reference: r.reference, iban: r.iban };
      return { ...facts, entityId: r.entity_id };
    },
  };
}

/** A budget line's label when the caller may read it: its entity in scope, or an organisation-wide line. */
export async function budgetLineLabel(db: CoreDatabase, q: { id: string; organisationId: string; entityIds: readonly string[] }): Promise<string | null> {
  const r = await db.pool.query<{ path: unknown }>(
    "SELECT path FROM budget_line WHERE id = $1 AND organisation_id = $2 AND (entity_id IS NULL OR entity_id = ANY($3))",
    [q.id, q.organisationId, [...q.entityIds]],
  );
  const path = r.rows[0]?.path;
  if (path === undefined) return null;
  return Array.isArray(path) ? path.map(String).join(" · ") : String(path);
}
