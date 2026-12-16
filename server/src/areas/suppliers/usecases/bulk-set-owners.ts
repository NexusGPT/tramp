import { z } from "zod";
import { notFound } from "../../../core/index.js";
import { parseOr400 } from "../domain/basics.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { PersonIds } from "./set-supplier-owners.js";

const Body = z.object({ supplierIds: z.array(z.string().regex(/^sup_[0-9a-z]{6,40}$/)).min(1).max(500), personIds: PersonIds, mode: z.enum(["add", "replace"]) }).strict();

/** POST /v1/suppliers/owners/bulk (SUP-16): adds or sets owners on many suppliers of the organisation at once. */
export async function bulkSetOwners(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(Body, body);
  const { pool } = d.db;
  const ids = [...new Set(b.supplierIds)];
  const found = await pool.query<{ id: string }>(`SELECT id FROM supplier WHERE organisation_id = $1 AND id = ANY($2::text[])`, [d.session.organisationId, ids]);
  if (found.rows.length !== ids.length) throw notFound();
  await inTransaction(pool, async (tx) => {
    for (const s of ids) {
      if (b.mode === "replace") await tx.query(`DELETE FROM supplier_owner WHERE supplier_id = $1 AND organisation_id = $2`, [s, d.session.organisationId]);
      for (const p of new Set(b.personIds)) {
        await tx.query(`INSERT INTO supplier_owner (organisation_id, supplier_id, person_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [d.session.organisationId, s, p]);
      }
    }
  });
  return { id: ids[0] ?? null, suppliers: ids.length, personIds: [...new Set(b.personIds)], mode: b.mode };
}
