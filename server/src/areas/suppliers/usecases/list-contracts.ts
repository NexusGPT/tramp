import { listContractRows } from "../adapters/contract-store.js";
import { parseOr400 } from "../domain/basics.js";
import { ListContractsQuery } from "../domain/contract-schemas.js";
import type { Deps } from "./deps.js";
import { contractView } from "./contract-view.js";

/** GET /v1/contracts (W12): the contracts of the reader's entities, by supplier, entity and shown status. */
export async function listContracts(d: Deps, query: unknown): Promise<Record<string, unknown>> {
  const q = parseOr400(ListContractsQuery, query);
  const today = d.ports.clock.today();
  const rows = await listContractRows(d.db.pool, d.session.organisationId, d.session.entityIds, { supplierId: q.supplierId ?? null, entityId: q.entityId ?? null });
  const contracts = rows.map((c) => contractView(c, today)).filter((c) => q.status === undefined || c.status === q.status);
  return { contracts };
}
