import { notFound } from "../../../core/index.js";
import { getContractRow, insertContract } from "../adapters/contract-store.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { CreateContractBody } from "../domain/contract-schemas.js";
import type { Deps } from "./deps.js";
import { contractView } from "./contract-view.js";

/**
 * POST /v1/contracts (SUP-35), right `add_contract`: a contract of one supplier for one entity of the caller's
 * scope (the core refused an entity outside it before this runs), stored `active`; its shown status and days left
 * come from the service clock.
 */
export async function createContract(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(CreateContractBody, body);
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  if (!entityIds.includes(b.entityId)) throw notFound();
  if ((await getSupplierRow(pool, organisationId, b.supplierId)) === null) throw notFound();
  const id = newV2Id("ctr");
  await insertContract(pool, {
    id, organisationId, supplierId: b.supplierId, entityId: b.entityId, name: b.name, totalCents: b.amount.cents, totalCurrency: b.amount.currency,
    startOn: b.startsOn, endOn: b.endsOn ?? null, lastDateToAct: b.lastDateToAct ?? null, autoRenew: b.autoRenew ?? false, billingRhythm: b.billingRhythm ?? null,
    status: "active", renewalStatus: "none", snoozedUntil: null, renewsContractId: null, mergedIntoId: null, source: "person",
  });
  const row = await getContractRow(pool, organisationId, entityIds, id);
  if (row === null) throw notFound();
  return { id, contract: contractView(row, d.ports.clock.today()) };
}
