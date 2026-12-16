import type pg from "pg";

/**
 * Every column of the database that points at `supplier(id)`, read from the catalog (foreign keys), so that a merge
 * moves the records of every area, including the ones added after this part. Names come from the catalog, never
 * from a request, and are quoted as identifiers.
 */
export async function supplierReferences(db: pg.PoolClient): Promise<Array<{ table: string; column: string }>> {
  const r = await db.query<{ table_name: string; column_name: string }>(
    `SELECT k.table_name, k.column_name
       FROM information_schema.referential_constraints c
       JOIN information_schema.key_column_usage k ON k.constraint_name = c.constraint_name AND k.constraint_schema = c.constraint_schema
       JOIN information_schema.constraint_column_usage u ON u.constraint_name = c.unique_constraint_name AND u.constraint_schema = c.unique_constraint_schema
      WHERE u.table_name = 'supplier' AND u.column_name = 'id' AND k.table_schema = current_schema()
      ORDER BY k.table_name, k.column_name`,
  );
  return r.rows.map((x) => ({ table: x.table_name, column: x.column_name }));
}

const ident = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** How many records each referencing column holds for one supplier (a merge's dry run). */
export async function countReferences(db: pg.PoolClient, refs: Array<{ table: string; column: string }>, supplierId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const ref of refs) {
    const r = await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${ident(ref.table)} WHERE ${ident(ref.column)} = $1`, [supplierId]);
    const n = Number(r.rows[0]?.n ?? 0);
    if (n > 0) out[`${ref.table}.${ref.column}`] = n;
  }
  return out;
}

/** Points every record of `fromId` at `toId` (both of ONE organisation: the caller checked it). */
export async function moveReferences(db: pg.PoolClient, refs: Array<{ table: string; column: string }>, fromId: string, toId: string): Promise<void> {
  for (const ref of refs) await db.query(`UPDATE ${ident(ref.table)} SET ${ident(ref.column)} = $2 WHERE ${ident(ref.column)} = $1`, [fromId, toId]);
}

/** The merged supplier's IBANs and domains join the kept one's, then the merged row goes. */
export async function absorbSupplier(db: pg.PoolClient, organisationId: string, keptId: string, goneId: string): Promise<void> {
  await db.query(
    `UPDATE supplier k SET
        known_ibans = ARRAY(SELECT DISTINCT x FROM unnest(k.known_ibans || g.known_ibans) x),
        email_domains = ARRAY(SELECT DISTINCT x FROM unnest(k.email_domains || g.email_domains) x),
        email = COALESCE(k.email, g.email)
       FROM supplier g WHERE k.id = $1 AND g.id = $2 AND k.organisation_id = $3 AND g.organisation_id = $3`,
    [keptId, goneId, organisationId],
  );
  await db.query(`DELETE FROM supplier WHERE id = $1 AND organisation_id = $2`, [goneId, organisationId]);
}
