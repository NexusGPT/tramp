/**
 * Who may use the portal under an email (bill-pay.md section 9: "The supplier portal's people are not `person` rows").
 * One `portal_person` row per organisation and email; its supplier_ids are the suppliers it speaks for, and that row
 * decides. The supplier's billing email on record (an email code to that address
 * proves control of it) only MAKES the row, at the first sign-in in that organisation; from then on an invite adds a
 * supplier and a removal or a revoke takes one off for good: a later sign-in never brings it back.
 */
import type pg from "pg";
import { newPortalId } from "./ids.js";

export type Sql = pg.Pool | pg.PoolClient;

export interface PortalPerson {
  id: string;
  organisationId: string;
  supplierIds: string[];
}

/** True when the portal would open for this (lower-case) email: a portal person holding a supplier, or a billing email with no portal person yet. */
export async function knownToPortal(sql: Sql, email: string): Promise<boolean> {
  const found = await sql.query(
    `SELECT 1 FROM portal_person WHERE lower(email) = $1 AND cardinality(supplier_ids) > 0
     UNION ALL
     SELECT 1 FROM supplier s WHERE lower(btrim(s.email)) = $1
       AND NOT EXISTS (SELECT 1 FROM portal_person p WHERE p.organisation_id = s.organisation_id AND lower(p.email) = $1)
     LIMIT 1`,
    [email],
  );
  return (found.rowCount ?? 0) > 0;
}

/** The portal people of an email with their suppliers (suppliers that no longer exist are left out). */
export async function portalPeopleOf(sql: Sql, email: string): Promise<PortalPerson[]> {
  const rows = await sql.query<{ id: string; organisation_id: string; supplier_ids: string[] }>(
    `SELECT p.id, p.organisation_id,
            ARRAY(SELECT s.id FROM supplier s WHERE s.id = ANY (p.supplier_ids) AND s.organisation_id = p.organisation_id ORDER BY s.id) AS supplier_ids
     FROM portal_person p WHERE lower(p.email) = $1 ORDER BY p.organisation_id, p.id`,
    [email],
  );
  return rows.rows.map((r) => ({ id: r.id, organisationId: r.organisation_id, supplierIds: r.supplier_ids }));
}

/** Inside a transaction: adds `supplierIds` to the organisation's portal person of `email`, creating the row when absent. */
export async function addSuppliersIn(tx: pg.PoolClient, input: { organisationId: string; email: string; supplierIds: string[]; invitedBy: string | null }): Promise<string> {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`portal-person:${input.organisationId}:${input.email}`]);
  const found = (await tx.query<{ id: string }>(`SELECT id FROM portal_person WHERE organisation_id = $1 AND lower(email) = $2 ORDER BY id LIMIT 1`, [input.organisationId, input.email])).rows[0];
  if (found) {
    await tx.query(`UPDATE portal_person SET supplier_ids = ARRAY(SELECT DISTINCT unnest(supplier_ids || $2::text[]) ORDER BY 1) WHERE id = $1`, [found.id, input.supplierIds]);
    return found.id;
  }
  const id = newPortalId("portal_person");
  await tx.query(`INSERT INTO portal_person (id, organisation_id, email, supplier_ids, invited_by) VALUES ($1, $2, $3, $4::text[], $5)`, [
    id,
    input.organisationId,
    input.email,
    input.supplierIds,
    input.invitedBy,
  ]);
  return id;
}

/** Inside the sign-in's transaction: makes the missing portal people from billing emails, stamps the sign-in, reads them back. */
export async function openPortalPeople(tx: pg.PoolClient, email: string, now: string): Promise<PortalPerson[]> {
  const billing = await tx.query<{ organisation_id: string; ids: string[] }>(
    `SELECT s.organisation_id, array_agg(s.id ORDER BY s.id) AS ids FROM supplier s
     WHERE lower(btrim(s.email)) = $1 AND NOT EXISTS (SELECT 1 FROM portal_person p WHERE p.organisation_id = s.organisation_id AND lower(p.email) = $1)
     GROUP BY s.organisation_id`,
    [email],
  );
  for (const row of billing.rows) await addSuppliersIn(tx, { organisationId: row.organisation_id, email, supplierIds: row.ids, invitedBy: null });
  await tx.query(`UPDATE portal_person SET last_sign_in_at = $2 WHERE lower(email) = $1`, [email, now]);
  return portalPeopleOf(tx, email);
}
