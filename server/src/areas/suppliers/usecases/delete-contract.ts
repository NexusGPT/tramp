import { notFound } from "../../../core/index.js";
import { deleteContractRow, getContractRow } from "../adapters/contract-store.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";

/** DELETE /v1/contracts/{contractId}, right `edit_contract`: the contract with its lines, links, terms and briefs. */
export async function deleteContract(d: Deps, contractId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  if ((await getContractRow(pool, organisationId, entityIds, contractId)) === null) throw notFound();
  await inTransaction(pool, (tx) => deleteContractRow(tx, organisationId, contractId));
  return { id: contractId, deleted: true };
}
