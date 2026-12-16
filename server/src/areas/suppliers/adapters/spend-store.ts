import type pg from "pg";

/**
 * What a supplier was paid and billed, ALWAYS inside the reader's entities (vendors.md section 7: "Its spend and
 * bills show only entities in the reader's scope"; SUP-01, SUP-03, HR-SUP-10). A payment to a supplier is an
 * outgoing movement to one of its known accounts: `known_ibans` (version 1) or a `supplier_bank_account` in state
 * `known` (rule L1). IBANs are compared without spaces, in capitals.
 */
const KNOWN_OF = `(SELECT upper(replace(k, ' ', '')) FROM unnest(s.known_ibans) k
  UNION SELECT upper(replace(a.iban, ' ', '')) FROM supplier_bank_account a WHERE a.supplier_id = s.id AND a.state = 'known' AND a.iban IS NOT NULL)`;

/** Spend in cents per supplier since `since`, over the reader's entities; a supplier with none answers 0. */
export async function spendOf(pool: pg.Pool, organisationId: string, supplierIds: string[], entityIds: string[], since: string): Promise<Map<string, number>> {
  const out = new Map(supplierIds.map((id) => [id, 0]));
  if (supplierIds.length === 0 || entityIds.length === 0) return out;
  const r = await pool.query<{ id: string; cents: string }>(
    `SELECT s.id, COALESCE(SUM(m.amount_cents), 0) AS cents
       FROM supplier s
       JOIN movement m ON m.direction = 'out' AND m.entity_id = ANY($3::text[]) AND m.date >= $4::date
        AND upper(replace(COALESCE(m.counterparty_iban, ''), ' ', '')) IN ${KNOWN_OF}
      WHERE s.id = ANY($1::text[]) AND s.organisation_id = $2
      GROUP BY s.id`,
    [supplierIds, organisationId, entityIds, since],
  );
  for (const row of r.rows) out.set(row.id, Number(row.cents));
  return out;
}

export interface BillLine {
  id: string;
  entityId: string;
  number: string;
  totalCents: number;
  issuedOn: string | null;
  dueOn: string;
  stage: string;
}

/** The supplier's most recent bills in the reader's entities (SUP-03). The bill's IBAN is never part of it (HR-SUP-01). */
export async function recentBills(pool: pg.Pool, supplierId: string, entityIds: string[], limit: number): Promise<BillLine[]> {
  if (entityIds.length === 0) return [];
  const r = await pool.query<BillLine>(
    `SELECT id, entity_id AS "entityId", number, total_cents::int AS "totalCents", to_char(issued_on, 'YYYY-MM-DD') AS "issuedOn",
            to_char(due_on, 'YYYY-MM-DD') AS "dueOn", stage
       FROM bill WHERE supplier_id = $1 AND entity_id = ANY($2::text[]) ORDER BY created_at DESC, id LIMIT $3`,
    [supplierId, entityIds, limit],
  );
  return r.rows;
}

export interface MovementLine {
  id: string;
  entityId: string;
  date: string;
  amountCents: number;
  counterparty: string;
}

/** The supplier's outgoing movements since `since`, in the reader's entities (SUP-03: the €1,212.00 of 8 Oct 2026). */
export async function recentMovements(pool: pg.Pool, organisationId: string, supplierId: string, entityIds: string[], since: string, limit: number): Promise<MovementLine[]> {
  if (entityIds.length === 0) return [];
  const r = await pool.query<MovementLine>(
    `SELECT m.id, m.entity_id AS "entityId", to_char(m.date, 'YYYY-MM-DD') AS date, m.amount_cents::int AS "amountCents", m.counterparty
       FROM supplier s
       JOIN movement m ON m.direction = 'out' AND m.entity_id = ANY($3::text[]) AND m.date >= $4::date
        AND upper(replace(COALESCE(m.counterparty_iban, ''), ' ', '')) IN ${KNOWN_OF}
      WHERE s.id = $1 AND s.organisation_id = $2
      ORDER BY m.date DESC, m.id LIMIT $5`,
    [supplierId, organisationId, entityIds, since, limit],
  );
  return r.rows;
}
