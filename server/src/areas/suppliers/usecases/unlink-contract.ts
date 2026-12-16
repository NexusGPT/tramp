import { notFound } from "../../../core/index.js";
import { getContractRow } from "../adapters/contract-store.js";
import { deleteLink, linksOf } from "../adapters/contract-use-store.js";
import { parseOr400 } from "../domain/basics.js";
import { LinkBody } from "../domain/contract-schemas.js";
import type { Deps } from "./deps.js";

/** DELETE /v1/contracts/{contractId}/links (SUP-47): the subject no longer counts against the contract. */
export async function unlinkContract(d: Deps, contractId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(LinkBody, body);
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  if ((await getContractRow(pool, organisationId, entityIds, contractId)) === null) throw notFound();
  if ((await deleteLink(pool, organisationId, contractId, b.subjectId)) === 0) throw notFound();
  return { id: contractId, links: await linksOf(pool, organisationId, contractId) };
}
