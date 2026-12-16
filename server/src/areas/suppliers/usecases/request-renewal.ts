import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getContractRow, insertContract, updateContract } from "../adapters/contract-store.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { RenewalBody } from "../domain/contract-schemas.js";
import { addDays, daysBetween } from "../domain/dates.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { contractView } from "./contract-view.js";

/**
 * POST /v1/contracts/{contractId}/renewal (SUP-40), right `add_contract`: the renewal contract, made from the old one
 * (same supplier and entity, the next period of the same length, the same total unless given) with source `renewal`
 * and `renews_contract_id` = the old one, so it shows "Renews ctr_…". The old contract's renewal status becomes
 * `requested`. A contract already renewed or merged answers `conflict`. The purchase request and its AI prefill
 * (procurement.md) attach when that part offers its port; until then the renewal waits as this contract.
 */
export async function requestRenewal(d: Deps, contractId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(RenewalBody, body);
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  const old = await getContractRow(pool, organisationId, entityIds, contractId);
  if (old === null) throw notFound();
  if (old.status === "renewed" || old.status === "merged" || old.renewalStatus === "requested") {
    throw new ApiFailure("conflict", `the contract is already ${old.renewalStatus === "requested" ? "being renewed" : old.status}`);
  }
  const length = old.endOn === null ? 365 : daysBetween(old.startOn, old.endOn);
  const startOn = b.startsOn ?? (old.endOn === null ? d.ports.clock.today() : addDays(old.endOn, 1));
  const endOn = b.endsOn === undefined ? addDays(startOn, length) : b.endsOn;
  if (endOn !== null && endOn < startOn) throw new ApiFailure("invalid", "the end is before the start", { fields: [{ path: "/endsOn", problem: "before startsOn" }] });
  const id = newV2Id("ctr");
  await inTransaction(pool, async (tx) => {
    await insertContract(tx, {
      ...old, id, organisationId, name: b.name ?? old.name, totalCents: b.amount?.cents ?? old.totalCents, totalCurrency: b.amount?.currency ?? old.totalCurrency,
      startOn, endOn, lastDateToAct: null, status: "active", renewalStatus: "none", snoozedUntil: null, renewsContractId: old.id, mergedIntoId: null, source: "renewal",
    });
    await updateContract(tx, organisationId, old.id, { renewalStatus: "requested" });
  });
  const made = await getContractRow(pool, organisationId, entityIds, id);
  if (made === null) throw notFound();
  return { id, contract: contractView(made, d.ports.clock.today()) };
}
