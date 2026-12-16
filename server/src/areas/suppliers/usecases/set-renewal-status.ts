import { notFound } from "../../../core/index.js";
import { getContractRow, updateContract } from "../adapters/contract-store.js";
import type { ContractRow } from "../adapters/contract-store.js";
import { parseOr400 } from "../domain/basics.js";
import { RenewalStatusBody } from "../domain/contract-schemas.js";
import type { Deps } from "./deps.js";
import { contractView } from "./contract-view.js";

/**
 * POST /v1/contracts/{contractId}/renewal-status (SUP-41), right `edit_contract`: renewed, not renewing, snoozed
 * until a date, or back to none. `renewed` and `not_renewing` also set the contract's status, which the dates then
 * no longer override (domain/contract-view.ts).
 */
export async function setRenewalStatus(d: Deps, contractId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(RenewalStatusBody, body);
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  const c = await getContractRow(pool, organisationId, entityIds, contractId);
  if (c === null) throw notFound();
  const set: Partial<ContractRow> = { renewalStatus: b.status, snoozedUntil: b.status === "snoozed" ? (b.snoozedUntil ?? null) : null };
  if (b.status === "renewed" || b.status === "not_renewing") set.status = b.status;
  else if (c.status === "renewed" || c.status === "not_renewing") set.status = "active";
  await updateContract(pool, organisationId, contractId, set);
  const after = await getContractRow(pool, organisationId, entityIds, contractId);
  if (after === null) throw notFound();
  return { id: contractId, contract: contractView(after, d.ports.clock.today()) };
}
