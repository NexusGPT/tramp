import { V2 } from "@tramp/contracts";
import type pg from "pg";
import { VatCheck } from "../records.js";

type Db = Pick<pg.Pool, "query"> | pg.PoolClient;

const SELECT = `SELECT id, organisation_id, entity_id, document_id, country, rules, vat_cents, vat_currency, recoverable_cents, recoverable_currency,
  source, confidence, decided_by FROM vat_check`;

const money = (cents: unknown, currency: unknown): V2.Money | null =>
  cents === null || cents === undefined ? null : V2.Money.parse({ cents: Number(cents), currency });

function toCheck(row: Record<string, unknown>): VatCheck {
  return VatCheck.parse({
    id: row.id, organisationId: row.organisation_id, entityId: row.entity_id, documentId: row.document_id, country: row.country,
    rules: row.rules, vat: money(row.vat_cents, row.vat_currency), recoverable: money(row.recoverable_cents, row.recoverable_currency),
    source: row.source, confidence: row.confidence ?? null, decidedBy: row.decided_by ?? null,
  });
}

/** One check of the caller's organisation and entities, or null (the same not_found for both). */
export async function readVatCheck(db: Db, organisationId: string, entityIds: readonly string[], id: string, lock = false): Promise<VatCheck | null> {
  const r = await db.query(`${SELECT} WHERE id = $1 AND organisation_id = $2 AND entity_id = ANY($3::text[])${lock ? " FOR UPDATE" : ""}`, [id, organisationId, [...entityIds]]);
  return r.rows[0] === undefined ? null : toCheck(r.rows[0]);
}

export async function writeVatCheck(db: Db, c: VatCheck): Promise<void> {
  await db.query(
    `INSERT INTO vat_check (id, organisation_id, entity_id, document_id, country, rules, vat_cents, vat_currency, recoverable_cents, recoverable_currency, source, confidence, decided_by)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (id) DO UPDATE SET rules = EXCLUDED.rules, vat_cents = EXCLUDED.vat_cents, vat_currency = EXCLUDED.vat_currency,
       recoverable_cents = EXCLUDED.recoverable_cents, recoverable_currency = EXCLUDED.recoverable_currency, source = EXCLUDED.source,
       confidence = EXCLUDED.confidence, decided_by = EXCLUDED.decided_by`,
    [c.id, c.organisationId, c.entityId, c.documentId, c.country, JSON.stringify(c.rules), c.vat?.cents ?? null, c.vat?.currency ?? null,
      c.recoverable?.cents ?? null, c.recoverable?.currency ?? null, c.source, c.confidence, c.decidedBy],
  );
}

/** A document's line is synced when a sure or confirmed pair links it to a movement the accounting software holds. */
export async function documentSynced(db: Db, organisationId: string, documentId: string): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM pair p JOIN sync_item s ON s.subject_id = p.movement_id AND s.organisation_id = $1
      WHERE p.document_id = $2 AND p.state IN ('sure', 'confirmed') AND s.state IN ('synced', 'exported', 'marked_synced') LIMIT 1`,
    [organisationId, documentId],
  );
  return r.rowCount !== 0;
}

/** Recoverable VAT: the share in basis points of the VAT amount, rounded once, half up, in exact integers. */
export function recoverableOf(vat: V2.Money, basisPoints: number): V2.Money {
  return { cents: Number((BigInt(vat.cents) * BigInt(basisPoints) * 2n + 10000n) / 20000n), currency: vat.currency };
}
