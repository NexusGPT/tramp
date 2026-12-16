import { notFound } from "../../../core/index.js";
import { getContractRow } from "../adapters/contract-store.js";
import { linksOf, useOf } from "../adapters/contract-use-store.js";
import type { Deps } from "./deps.js";
import { contractView, useView } from "./contract-view.js";

/**
 * GET /v1/contracts/{contractId} (SUP-48): the contract, its use (paid by bill, by movement, pending, against the
 * total: "€4,000.00 of €4,800.00 paid, 83%") and its links. A contract of an entity outside the reader's scope
 * answers not_found with the body of a missing one (HR-SUP-15; the {contractId} scope resolver answers first).
 */
export async function getContract(d: Deps, contractId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  const c = await getContractRow(pool, organisationId, entityIds, contractId);
  if (c === null) throw notFound();
  const [use, links] = await Promise.all([useOf(pool, organisationId, c.id, c.entityId), linksOf(pool, organisationId, c.id)]);
  return { id: c.id, contract: contractView(c, d.ports.clock.today()), use: useView(c, use), links };
}
