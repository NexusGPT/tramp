import { z } from "zod";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { areaPort } from "../../../ports/v2/index.js";
import { areaId } from "../domain/constants.js";
import { treeProblems } from "../domain/tree.js";
import { callOf, parsed } from "./common.js";

/**
 * The reusable pieces of the policy screen: blocks (a saved part of a tree, version 0 = draft, published = +1) and
 * matrices (approvers by a field, in columns or amount thresholds). A matrix proposal from a file or a question is
 * the AI's (svc-ai-helpers' port: 501 until it lands).
 */
const BlockBody = z.object({ name: z.string().trim().min(1).max(120), tree: z.unknown() }).strict();
const BlockRef = z.object({ blockId: z.string().regex(/^ablk_[0-9a-z]{6,40}$/) }).strict();
const CUR = z.string().regex(/^[A-Z]{3}$/);
const MatrixBody = z
  .object({ name: z.string().trim().min(1).max(120), mode: z.enum(["columns", "thresholds"]), groupByField: z.string().min(1).max(60), currency: CUR, defaults: z.string().min(1).max(200), resultColumns: z.array(z.string().min(1).max(60)).max(20).default([]), cells: z.array(z.record(z.string(), z.unknown())).max(2000) })
  .strict();
const BLOCK_COLS = `id, name, tree, version::int AS version, created_by AS "createdBy"`;
const MATRIX_COLS = `id, name, mode, group_by_field AS "groupByField", currency, default_approvers AS "defaults", result_columns AS "resultColumns", cells, source`;

function checkTree(tree: unknown): void {
  const problems = treeProblems(tree, "");
  if (problems.length > 0) throw new ApiFailure("invalid", `the block's tree has problems: ${problems.map((p) => p.problem).join("; ")}`, { fields: problems });
}

export async function listApprovalBlocks(ctx: UseCaseContext) {
  const { session, db } = callOf(ctx);
  return { items: (await db.pool.query(`SELECT ${BLOCK_COLS} FROM approval_block WHERE organisation_id = $1 ORDER BY name, id`, [session.organisationId])).rows };
}
export async function createApprovalBlock(ctx: UseCaseContext, rawBody: unknown) {
  const b = parsed(BlockBody, rawBody, "body");
  checkTree(b.tree);
  const { session, db } = callOf(ctx);
  const id = areaId("block");
  await db.pool.query(`INSERT INTO approval_block (id, organisation_id, name, tree, version, created_by) VALUES ($1, $2, $3, $4, 0, $5)`, [id, session.organisationId, b.name, JSON.stringify(b.tree), session.personId]);
  return { id, name: b.name, tree: b.tree, version: 0 };
}
export async function setBlockDraft(ctx: UseCaseContext, blockId: string, rawBody: unknown) {
  const b = parsed(BlockBody, rawBody, "body");
  checkTree(b.tree);
  const { session, db } = callOf(ctx);
  const r = await db.pool.query(`UPDATE approval_block SET name = $3, tree = $4 WHERE id = $1 AND organisation_id = $2 RETURNING ${BLOCK_COLS}`, [blockId, session.organisationId, b.name, JSON.stringify(b.tree)]);
  if (r.rowCount === 0) throw new ApiFailure("not_found", "no such record");
  return r.rows[0];
}
/** createPublish: the block's next version is the one policies take; deletePublish: back to an unpublished draft. */
export async function publishBlock(ctx: UseCaseContext, rawBody: unknown, publish: boolean) {
  const { blockId } = parsed(BlockRef, rawBody, "body");
  const { session, db } = callOf(ctx);
  const r = await db.pool.query(`UPDATE approval_block SET version = CASE WHEN $3 THEN version + 1 ELSE 0 END WHERE id = $1 AND organisation_id = $2 RETURNING ${BLOCK_COLS}`, [blockId, session.organisationId, publish]);
  if (r.rowCount === 0) throw new ApiFailure("not_found", "no such record");
  return r.rows[0];
}

export async function listMatrices(ctx: UseCaseContext) {
  const { session, db } = callOf(ctx);
  return { items: (await db.pool.query(`SELECT ${MATRIX_COLS} FROM approval_matrix WHERE organisation_id = $1 ORDER BY name, id`, [session.organisationId])).rows };
}
export async function createMatrix(ctx: UseCaseContext, rawBody: unknown) {
  const b = parsed(MatrixBody, rawBody, "body");
  const { session, db } = callOf(ctx);
  const id = areaId("matrix");
  await db.pool.query(
    `INSERT INTO approval_matrix (id, organisation_id, name, mode, group_by_field, currency, default_approvers, result_columns, cells, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::text[],$9,'person')`,
    [id, session.organisationId, b.name, b.mode, b.groupByField, b.currency, b.defaults, b.resultColumns, JSON.stringify(b.cells)],
  );
  return { id, ...b, source: "person" };
}
export async function updateMatrix(ctx: UseCaseContext, matrixId: string, rawBody: unknown) {
  const b = parsed(MatrixBody.partial(), rawBody, "body");
  const { session, db } = callOf(ctx);
  const r = await db.pool.query(
    `UPDATE approval_matrix SET name = coalesce($3, name), mode = coalesce($4, mode), group_by_field = coalesce($5, group_by_field), currency = coalesce($6, currency),
       default_approvers = coalesce($7, default_approvers), result_columns = coalesce($8::text[], result_columns), cells = coalesce($9::jsonb, cells)
     WHERE id = $1 AND organisation_id = $2 RETURNING ${MATRIX_COLS}`,
    [matrixId, session.organisationId, b.name ?? null, b.mode ?? null, b.groupByField ?? null, b.currency ?? null, b.defaults ?? null, b.resultColumns ?? null, b.cells === undefined ? null : JSON.stringify(b.cells)],
  );
  if (r.rowCount === 0) throw new ApiFailure("not_found", "no such record");
  return r.rows[0];
}
export async function proposeMatrix(ctx: UseCaseContext, rawBody: unknown) {
  const b = parsed(z.object({ file: z.unknown().optional(), question: z.string().max(1000).optional(), matrixId: z.string().optional() }).strict(), rawBody, "body");
  const { session } = callOf(ctx);
  const proposal = await areaPort("ai").propose({ session, organisationId: session.organisationId, subjectType: "approval_matrix", subjectId: b.matrixId ?? "new", kind: "approval_matrix", prompt: { question: b.question ?? null, hasFile: b.file !== undefined } });
  return { proposal };
}
