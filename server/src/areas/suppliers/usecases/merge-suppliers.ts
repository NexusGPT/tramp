import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getDuplicate, setDuplicateState } from "../adapters/duplicate-store.js";
import { absorbSupplier, countReferences, moveReferences, supplierReferences } from "../adapters/merge-store.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { parseOr400 } from "../domain/basics.js";
import { MergeBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";

/**
 * POST /v1/supplier-duplicates/{duplicateId}/merge (SUP-21, HR-SUP-11): keeps `primaryId` and moves every record of
 * the other supplier of the pair onto it (bills, contracts, accounts, contacts, changes, and every other store that
 * points at a supplier), then removes the other. Both suppliers are read WITH the caller's organisation first: a
 * primary of another organisation answers not_found and nothing moves. `primaryId` must be one of the pair
 * (`invalid` otherwise). `dryRun` answers the counts and writes nothing.
 */
export async function mergeSuppliers(d: Deps, duplicateId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(MergeBody, body);
  const { pool } = d.db;
  const { organisationId } = d.session;
  return inTransaction(pool, async (tx) => {
    const dup = await getDuplicate(tx, organisationId, duplicateId, true);
    if (dup === null) throw notFound();
    if ((await getSupplierRow(tx, organisationId, b.primaryId)) === null) throw notFound();
    const pair = [dup.firstSupplierId, dup.secondSupplierId];
    if (!pair.includes(b.primaryId)) throw new ApiFailure("invalid", "primaryId must be one of the two suppliers of this duplicate", { fields: [{ path: "/primaryId", problem: "not in the pair" }] });
    const otherId = pair.find((x) => x !== null && x !== b.primaryId);
    if (!otherId || (await getSupplierRow(tx, organisationId, otherId)) === null) throw notFound();
    if (dup.state !== "open") throw new ApiFailure("conflict", `the duplicate is already ${dup.state}`);
    const refs = await supplierReferences(tx);
    const moves = await countReferences(tx, refs, otherId);
    if (b.dryRun) return { id: duplicateId, dryRun: true, keep: b.primaryId, remove: otherId, moves };
    await setDuplicateState(tx, organisationId, duplicateId, "merged");
    await moveReferences(tx, refs.filter((r) => r.table !== "supplier_duplicate"), otherId, b.primaryId);
    await tx.query(`DELETE FROM supplier_duplicate WHERE organisation_id = $1 AND id <> $2 AND (first_supplier_id = $3 OR second_supplier_id = $3)`, [organisationId, duplicateId, otherId]);
    await tx.query(`UPDATE supplier_duplicate SET first_supplier_id = NULL WHERE id = $1 AND first_supplier_id = $2`, [duplicateId, otherId]);
    await tx.query(`UPDATE supplier_duplicate SET second_supplier_id = $3 WHERE id = $1 AND second_supplier_id = $2`, [duplicateId, otherId, b.primaryId]);
    await absorbSupplier(tx, organisationId, b.primaryId, otherId);
    return { id: duplicateId, dryRun: false, keep: b.primaryId, removed: otherId, moved: moves };
  });
}
