import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getContractRow } from "../adapters/contract-store.js";
import { insertLink, linkedElsewhere, linksOf } from "../adapters/contract-use-store.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { LinkBody } from "../domain/contract-schemas.js";
import type { Deps } from "./deps.js";

/** The tables a linked subject lives in, with the column that ties it to an entity (version 1 stores only). */
const SUBJECT_TABLE: Record<string, string> = { bill: "bill", movement: "movement", document: "document" };

/**
 * POST /v1/contracts/{contractId}/links (SUP-47): counts a bill, movement or document against the contract. The
 * subject must be of the contract's entity; one subject counts against one contract only (`conflict`, naming it).
 * Purchase orders and requests link once procurement.md's stores are read by this part.
 */
export async function linkContract(d: Deps, contractId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(LinkBody, body);
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  const c = await getContractRow(pool, organisationId, entityIds, contractId);
  if (c === null) throw notFound();
  const table = SUBJECT_TABLE[b.subjectType];
  if (table === undefined) throw new ApiFailure("not_built", `linking a ${b.subjectType} needs procurement.md's store, read by this part once svc-purchasing lands`);
  const found = await pool.query(`SELECT 1 FROM ${table} WHERE id = $1 AND entity_id = $2`, [b.subjectId, c.entityId]);
  if ((found.rowCount ?? 0) === 0) throw notFound();
  const other = await linkedElsewhere(pool, organisationId, contractId, b.subjectId);
  if (other !== null) throw new ApiFailure("conflict", `this ${b.subjectType} already counts against ${other}`);
  if (!(await linksOf(pool, organisationId, contractId)).some((l) => l.subjectId === b.subjectId)) {
    await insertLink(pool, { id: newV2Id("clk"), organisationId, contractId, subjectType: b.subjectType, subjectId: b.subjectId, source: "person", state: "confirmed" });
  }
  return { id: contractId, links: await linksOf(pool, organisationId, contractId) };
}
