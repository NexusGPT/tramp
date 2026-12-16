import { z } from "zod";
import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { SUP_CONTRACT_UPLOAD_MAX_FILES } from "../domain/constants.js";
import type { Deps } from "./deps.js";

const StartBody = z.object({ filesCount: z.number().int().min(1).max(SUP_CONTRACT_UPLOAD_MAX_FILES) }).strict();
const DoneBody = z.object({ uploadId: z.string().regex(/^cub_[0-9a-z]{6,40}$/) }).strict();

/**
 * The bulk contract upload of SUP-36 (vendors.md:317), right `add_contract`: start one (`reading`, with how many
 * files will come, at most SUP_CONTRACT_UPLOAD_MAX_FILES) and close it (`done`). The files themselves and their
 * AI reading are filesUpload (http/contracts.ts: 501 until a store for unread contract files exists).
 */
export async function createUpload(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(StartBody, body);
  const id = newV2Id("cub");
  await d.db.pool.query(`INSERT INTO contract_upload (id, organisation_id, files_count, state, started_by) VALUES ($1, $2, $3, 'reading', $4)`, [
    id, d.session.organisationId, b.filesCount, d.session.personId,
  ]);
  return { id, upload: { id, filesCount: b.filesCount, state: "reading" } };
}

export async function createDone(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(DoneBody, body);
  const r = await d.db.pool.query<{ state: string }>(`SELECT state FROM contract_upload WHERE id = $1 AND organisation_id = $2`, [b.uploadId, d.session.organisationId]);
  const row = r.rows[0];
  if (!row) throw notFound();
  if (row.state === "done") throw new ApiFailure("conflict", "the upload is already done");
  await d.db.pool.query(`UPDATE contract_upload SET state = 'done' WHERE id = $1 AND organisation_id = $2`, [b.uploadId, d.session.organisationId]);
  return { id: b.uploadId, upload: { id: b.uploadId, state: "done" } };
}
