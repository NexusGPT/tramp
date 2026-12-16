import { notFound } from "../../../core/index.js";
import { areaPort } from "../../../ports/v2/index.js";
import { getContractRow } from "../adapters/contract-store.js";
import type { Deps } from "./deps.js";
import { contractView } from "./contract-view.js";

/**
 * POST /v1/contracts/{contractId}/read (SUP-36): an AI proposal of the contract's values and key terms from its
 * files, through the AI port (svc-ai-helpers): 501 not_built until that part registers it, `needs_ai_key` without a
 * key. The proposal is answered for a person to accept; nothing is written on the contract by the AI.
 */
export async function readContract(d: Deps, contractId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  const c = await getContractRow(pool, organisationId, entityIds, contractId);
  if (c === null) throw notFound();
  const files = await pool.query<{ id: string; file_key: string }>(`SELECT id, file_key FROM supplier_file WHERE organisation_id = $1 AND contract_id = $2 ORDER BY id`, [organisationId, c.id]);
  const proposal = await areaPort("ai").propose({
    session: d.session,
    organisationId,
    subjectType: "contract",
    subjectId: c.id,
    kind: "contract_values",
    prompt: { contract: contractView(c, d.ports.clock.today()), fileIds: files.rows.map((f) => f.id) },
  });
  return { id: c.id, proposal };
}
