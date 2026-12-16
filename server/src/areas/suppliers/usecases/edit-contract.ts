import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getContractRow, updateContract } from "../adapters/contract-store.js";
import type { ContractRow } from "../adapters/contract-store.js";
import { parseOr400 } from "../domain/basics.js";
import { EditContractBody } from "../domain/contract-schemas.js";
import type { Deps } from "./deps.js";
import { contractView } from "./contract-view.js";

/** PATCH /v1/contracts/{contractId} (SUP-35), right `edit_contract`: the named fields; the dates must stay in order. */
export async function editContract(d: Deps, contractId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(EditContractBody, body);
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  const c = await getContractRow(pool, organisationId, entityIds, contractId);
  if (c === null) throw notFound();
  const set: Partial<ContractRow> = {};
  if (b.name !== undefined) set.name = b.name;
  if (b.amount !== undefined) {
    set.totalCents = b.amount.cents;
    set.totalCurrency = b.amount.currency;
  }
  if (b.startsOn !== undefined) set.startOn = b.startsOn;
  if (b.endsOn !== undefined) set.endOn = b.endsOn;
  if (b.lastDateToAct !== undefined) set.lastDateToAct = b.lastDateToAct;
  if (b.autoRenew !== undefined) set.autoRenew = b.autoRenew;
  if (b.billingRhythm !== undefined) set.billingRhythm = b.billingRhythm;
  const start = set.startOn ?? c.startOn;
  const end = set.endOn === undefined ? c.endOn : set.endOn;
  if (end !== null && end < start) throw new ApiFailure("invalid", "the end is before the start", { fields: [{ path: "/endsOn", problem: "before startsOn" }] });
  await updateContract(pool, organisationId, contractId, set);
  const after = await getContractRow(pool, organisationId, entityIds, contractId);
  if (after === null) throw notFound();
  return { id: contractId, contract: contractView(after, d.ports.clock.today()) };
}
