import { notFound } from "../../../core/index.js";
import { areaPort } from "../../../ports/v2/index.js";
import { getContractRow } from "../adapters/contract-store.js";
import { useOf } from "../adapters/contract-use-store.js";
import { newV2Id } from "../domain/basics.js";
import type { Deps } from "./deps.js";
import { contractView, useView } from "./contract-view.js";

/**
 * POST /v1/contracts/{contractId}/brief (SUP-42), right `read`: an AI proposal of the renewal brief from the
 * contract and its use, through the AI port of ai-agents.md (svc-ai-helpers): 501 not_built until that part
 * registers it, `needs_ai_key` (409) without a key. The brief is stored as a `renewal_brief`; it is never mailed
 * (HR-SUP-16: an AI writes, a person sends).
 */
export async function writeRenewalBrief(d: Deps, contractId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const { organisationId, entityIds, personId } = d.session;
  const c = await getContractRow(pool, organisationId, entityIds, contractId);
  if (c === null) throw notFound();
  const today = d.ports.clock.today();
  const use = useView(c, await useOf(pool, organisationId, c.id, c.entityId));
  const proposal = await areaPort("ai").propose({
    session: d.session,
    organisationId,
    subjectType: "contract",
    subjectId: c.id,
    kind: "renewal_brief",
    prompt: { contract: contractView(c, today), use },
  });
  const body = typeof proposal.value === "string" ? proposal.value : JSON.stringify(proposal.value);
  const id = newV2Id("rbr");
  await pool.query(
    `INSERT INTO renewal_brief (id, organisation_id, contract_id, body, sources, written_at, written_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, organisationId, c.id, body, JSON.stringify(proposal.sources), d.ports.clock.now(), personId],
  );
  return { id, brief: { id, contractId: c.id, body, proposalId: proposal.id, reason: proposal.reason } };
}
