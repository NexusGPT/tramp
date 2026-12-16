import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/** One `contract_link` row (vendors.md:314): a bill, movement, purchase order, request or document counted against a contract. */
export interface LinkRow {
  id: string;
  subjectType: string;
  subjectId: string;
  source: string;
  state: string;
}

export async function linksOf(db: Db, organisationId: string, contractId: string): Promise<LinkRow[]> {
  const r = await db.query<LinkRow>(
    `SELECT id, subject_type AS "subjectType", subject_id AS "subjectId", source, state FROM contract_link
      WHERE organisation_id = $1 AND contract_id = $2 AND state <> 'rejected' ORDER BY id`,
    [organisationId, contractId],
  );
  return r.rows;
}

/** The contract another live link of this subject belongs to, if any (a subject counts against one contract only). */
export async function linkedElsewhere(db: Db, organisationId: string, contractId: string, subjectId: string): Promise<string | null> {
  const r = await db.query<{ contract_id: string }>(
    `SELECT contract_id FROM contract_link WHERE organisation_id = $1 AND subject_id = $2 AND contract_id <> $3 AND state <> 'rejected' LIMIT 1`,
    [organisationId, subjectId, contractId],
  );
  return r.rows[0]?.contract_id ?? null;
}

export async function insertLink(db: Db, l: LinkRow & { organisationId: string; contractId: string }): Promise<void> {
  await db.query(
    `INSERT INTO contract_link (id, organisation_id, contract_id, subject_type, subject_id, source, state) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [l.id, l.organisationId, l.contractId, l.subjectType, l.subjectId, l.source, l.state],
  );
}

export async function deleteLink(db: Db, organisationId: string, contractId: string, subjectId: string): Promise<number> {
  const r = await db.query(`DELETE FROM contract_link WHERE organisation_id = $1 AND contract_id = $2 AND subject_id = $3`, [organisationId, contractId, subjectId]);
  return r.rowCount ?? 0;
}

export async function moveLinks(db: Db, organisationId: string, fromIds: string[], toId: string): Promise<void> {
  await db.query(`UPDATE contract_link SET contract_id = $3 WHERE organisation_id = $1 AND contract_id = ANY($2::text[])`, [organisationId, fromIds, toId]);
}

/**
 * What a contract has used (SUP-48): bills linked and paid, outgoing movements linked, and bills linked not yet
 * paid (pending), in cents. A linked subject outside the entity of the contract is not counted.
 */
export async function useOf(db: Db, organisationId: string, contractId: string, entityId: string): Promise<{ byBill: number; byMovement: number; pending: number }> {
  const r = await db.query<{ by_bill: string; by_movement: string; pending: string }>(
    `SELECT
       COALESCE((SELECT SUM(b.total_cents) FROM contract_link l JOIN bill b ON b.id = l.subject_id AND b.entity_id = $3
          WHERE l.organisation_id = $1 AND l.contract_id = $2 AND l.subject_type = 'bill' AND l.state <> 'rejected' AND b.stage = 'paid'), 0) AS by_bill,
       COALESCE((SELECT SUM(m.amount_cents) FROM contract_link l JOIN movement m ON m.id = l.subject_id AND m.entity_id = $3 AND m.direction = 'out'
          WHERE l.organisation_id = $1 AND l.contract_id = $2 AND l.subject_type = 'movement' AND l.state <> 'rejected'), 0) AS by_movement,
       COALESCE((SELECT SUM(b.total_cents) FROM contract_link l JOIN bill b ON b.id = l.subject_id AND b.entity_id = $3
          WHERE l.organisation_id = $1 AND l.contract_id = $2 AND l.subject_type = 'bill' AND l.state <> 'rejected' AND b.stage NOT IN ('paid', 'rejected')), 0) AS pending`,
    [organisationId, contractId, entityId],
  );
  const row = r.rows[0];
  return { byBill: Number(row?.by_bill ?? 0), byMovement: Number(row?.by_movement ?? 0), pending: Number(row?.pending ?? 0) };
}

/** Unit prices of one supplier's contract lines over time, per entity, in the reader's entities (supplierPriceHistory). */
export async function priceHistory(db: Db, organisationId: string, supplierId: string, entityIds: string[], product: string | null): Promise<Array<{ contractId: string; entityId: string; startOn: string; product: string; unitPriceCents: number; currency: string; unit: string | null }>> {
  const r = await db.query(
    `SELECT c.id AS "contractId", c.entity_id AS "entityId", to_char(c.start_on, 'YYYY-MM-DD') AS "startOn", l.product, l.unit_price_cents::float8 AS "unitPriceCents",
            l.unit_price_currency AS currency, l.unit
       FROM contract_line l JOIN contract c ON c.id = l.contract_id
      WHERE c.organisation_id = $1 AND c.supplier_id = $2 AND c.entity_id = ANY($3::text[]) AND ($4::text IS NULL OR l.product ILIKE $4)
      ORDER BY l.product, c.start_on, c.id`,
    [organisationId, supplierId, entityIds, product],
  );
  return r.rows;
}
