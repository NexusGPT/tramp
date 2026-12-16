import { z } from "zod";
import { dbOf, requireEntityInScope, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { activeConnectionOf } from "../adapters/connection-store.js";
import { SUBJECT_KINDS } from "../domain/rules.js";
import { parse } from "./parse.js";

/** One SFTP job (4.11, store sftp_job). The transfer itself is not built in this part: lastResult says so. */
export interface SftpJobRow {
  id: string;
  entityId: string;
  connectionId: string;
  direction: "export" | "import";
  kind: string;
  layoutId: string | null;
  folder: string;
  schedule: "daily" | "weekly";
  lastRunAt: string | null;
  lastResult: string | null;
}

const rowOf = (r: Record<string, unknown>): SftpJobRow => ({
  id: String(r.id),
  entityId: String(r.entity_id),
  connectionId: String(r.connection_id),
  direction: r.direction as SftpJobRow["direction"],
  kind: String(r.kind),
  layoutId: (r.layout_id as string | null) ?? null,
  folder: String(r.folder),
  schedule: r.schedule as SftpJobRow["schedule"],
  lastRunAt: r.last_run_at === null || r.last_run_at === undefined ? null : new Date(r.last_run_at as string).toISOString(),
  lastResult: (r.last_result as string | null) ?? null,
});

export const SftpJobBody = z
  .object({
    entityId: z.string(),
    direction: z.enum(["export", "import"]),
    kind: z.enum(SUBJECT_KINDS),
    layoutId: z.string().nullable(),
    folder: z.string().trim().min(1).max(300).regex(/^[^\0]+$/),
    schedule: z.enum(["daily", "weekly"]),
  })
  .strict();

export async function listSftpJobs(ctx: UseCaseContext, rawQuery: unknown): Promise<{ items: SftpJobRow[] }> {
  const session = sessionOf(ctx);
  const q = parse(z.object({ entityId: z.string().optional() }).strict(), rawQuery ?? {});
  const r = await dbOf(ctx).pool.query(`SELECT * FROM sftp_job WHERE entity_id = ANY($1::text[]) ORDER BY entity_id, id`, [q.entityId ? [q.entityId] : session.entityIds]);
  return { items: r.rows.map(rowOf) };
}

/** Creates or replaces a job on the entity's SFTP connection (its host, user and key are that connection's). */
export async function setSftpJob(ctx: UseCaseContext, jobId: string, rawBody: unknown): Promise<SftpJobRow> {
  const session = sessionOf(ctx);
  const body = parse(SftpJobBody, rawBody);
  requireEntityInScope(session, body.entityId);
  if (!/^sftp_[0-9a-z]{6,40}$/.test(jobId)) throw new ApiFailure("invalid", "a job id is sftp_ then 6 to 40 lowercase letters or digits");
  const db = dbOf(ctx).pool;
  if (body.layoutId !== null && (await db.query(`SELECT 1 FROM export_layout WHERE id = $1 AND entity_id = $2`, [body.layoutId, body.entityId])).rowCount === 0) {
    throw new ApiFailure("not_found", "no such record");
  }
  const conn = await activeConnectionOf(db, body.entityId);
  if (!conn || conn.provider !== "sftp") throw new ApiFailure("invalid", "this entity has no SFTP connection: connect one first (host, user, key)");
  const values = [jobId, session.organisationId, body.entityId, conn.id, body.direction, body.kind, body.layoutId, body.folder, body.schedule];
  const updated = await db.query(
    `UPDATE sftp_job SET entity_id = $3, connection_id = $4, direction = $5, kind = $6, layout_id = $7, folder = $8, schedule = $9 WHERE id = $1 AND organisation_id = $2`,
    values,
  );
  if ((updated.rowCount ?? 0) === 0) {
    await db.query(`INSERT INTO sftp_job (id, organisation_id, entity_id, connection_id, direction, kind, layout_id, folder, schedule) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, values);
  }
  const r = await db.query(`SELECT * FROM sftp_job WHERE id = $1 AND entity_id = ANY($2::text[])`, [jobId, session.entityIds]);
  return rowOf(r.rows[0]!);
}
