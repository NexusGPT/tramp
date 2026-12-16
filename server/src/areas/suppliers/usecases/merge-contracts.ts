import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getContractRow, updateContract } from "../adapters/contract-store.js";
import { moveLinks } from "../adapters/contract-use-store.js";
import { parseOr400 } from "../domain/basics.js";
import { MergeContractsBody } from "../domain/contract-schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";

/**
 * POST /v1/contracts/merge (SUP-39), right `edit_contract`: the other contracts' links move to the primary and each
 * other contract becomes `merged` into it. All must be of the same supplier and entity, in the reader's scope.
 */
export async function mergeContracts(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(MergeContractsBody, body);
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  const ids = [...new Set(b.otherIds)].filter((x) => x !== b.primaryId);
  const primary = await getContractRow(pool, organisationId, entityIds, b.primaryId);
  if (primary === null) throw notFound();
  for (const id of ids) {
    const o = await getContractRow(pool, organisationId, entityIds, id);
    if (o === null) throw notFound();
    if (o.supplierId !== primary.supplierId || o.entityId !== primary.entityId) throw new ApiFailure("invalid", `${id} is of another supplier or entity than ${primary.id}`);
    if (o.status === "merged") throw new ApiFailure("conflict", `${id} is already merged`);
  }
  await inTransaction(pool, async (tx) => {
    await moveLinks(tx, organisationId, ids, primary.id);
    for (const id of ids) await updateContract(tx, organisationId, id, { status: "merged", mergedIntoId: primary.id });
  });
  return { id: primary.id, merged: ids };
}
