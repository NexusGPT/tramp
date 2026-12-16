import { z } from "zod";
import type { V2 } from "@tramp/contracts";
import { SIGNED_LINK_SECONDS } from "../../../adapters/files/keys.js";
import { requireRight } from "../../../core/access.js";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { markCodingsSynced } from "../adapters/coding-store.js";
import { activeConnectionOf } from "../adapters/connection-store.js";
import { newIdOf } from "../adapters/db.js";
import { exportIn, exportsOf, insertExport, layoutIn, setExportReset } from "../adapters/export-store.js";
import type { ExportRow } from "../adapters/export-store.js";
import { insertItem } from "../adapters/item-store.js";
import { STANDARD_COLUMNS, exportCsv } from "../domain/csv.js";
import { totalsByCurrency } from "../domain/rules.js";
import { FILE_PROVIDERS } from "../domain/providers.js";
import { SUBJECT_KINDS, idempotencyKeyOf } from "../domain/rules.js";
import { foundOr404 } from "./items.js";
import { parse } from "./parse.js";
import { readyRowsOf } from "./ready-rows.js";

export const ExportBody = z
  .object({
    entityId: z.string(),
    subjectKind: z.enum(SUBJECT_KINDS),
    itemIds: z.array(z.string()).min(1).max(5000).nullable(),
    allReady: z.boolean(),
    layoutId: z.string().nullable(),
    choice: z.enum(["mark_as_synced", "just_download", "preview"]),
  })
  .strict();

/**
 * Export (SYNC-25): the ready rows of ONE entity (SYNC-HR-12) as a file behind a signed link. A row missing a required
 * field stays out and is named (SYNC-24); picked rows that are missing one refuse the export. Only "Export and mark as
 * synced" marks the rows (items `exported`, codings synced by file); every choice writes an Export history row.
 * `itemIds` are the subject ids of the Ready to export rows (no sync item exists before an export).
 */
export async function exportItems(ctx: UseCaseContext, rawBody: unknown) {
  const session = sessionOf(ctx);
  const body = parse(ExportBody, rawBody);
  if (!body.allReady && body.itemIds === null) throw new ApiFailure("invalid", "pick rows (itemIds) or send allReady: true");
  // Spec section 6 (spine 18): an accountant downloads and previews; only sync_accounting marks rows synced. The core
  // already refused a person who is not active, so the right is asked for an active person.
  if (body.choice === "mark_as_synced") requireRight(session, "active", "sync_accounting");
  const db = dbOf(ctx);
  if (body.itemIds !== null) {
    const mine = await db.pool.query(`SELECT count(*)::int AS n FROM movement WHERE entity_id = $1 AND id = ANY($2::text[])`, [body.entityId, [...new Set(body.itemIds)]]);
    if (Number(mine.rows[0]?.n) !== new Set(body.itemIds).size) throw new ApiFailure("not_found", "no such record");
  }
  const conn = await activeConnectionOf(db.pool, body.entityId);
  if (!conn || !FILE_PROVIDERS.has(conn.provider)) throw new ApiFailure("invalid", "this entity has no file connection: set one up in Accounting software");
  const layout = body.layoutId === null ? null : foundOr404(await layoutIn(db.pool, [body.entityId], body.layoutId));
  const entityName = String((await db.pool.query(`SELECT name FROM entity WHERE id = $1`, [body.entityId])).rows[0]?.name ?? "");
  const now = ctx.ports.clock.now();
  const id = newIdOf("exf");
  const fileKey = `${body.entityId}/exports/${id}.csv`;
  // One export of an entity's kind at a time: the rows are read AND marked under its lock, so two taps on "Export and
  // mark as synced" export each row once (the second finds nothing ready).
  const { found, row } = await withTransaction(db, async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('sync_export:' || $1 || ':' || $2))`, [body.entityId, body.subjectKind]);
    const found = await readyRowsOf(tx, body.entityId, { requireFields: true, kind: body.subjectKind, onlyIds: body.allReady ? null : body.itemIds });
    if (!body.allReady && found.blocked.length > 0) {
      const fields = found.blocked.map((b) => ({ path: b.subjectId, problem: `missing ${b.missing.join(", ")}` }));
      throw new ApiFailure("invalid", `${found.blocked.length} row(s) miss a required field`, { fields });
    }
    if (found.subjects.length === 0) throw new ApiFailure("invalid", "Nothing ready to export");
    const csv = exportCsv(found.subjects, entityName, layout?.columns ?? STANDARD_COLUMNS, layout?.refundsNegative ?? false);
    await ctx.ports.files.put({ key: fileKey, bytes: new TextEncoder().encode(csv), contentType: "text/csv" });
    const row: Omit<ExportRow, "state"> = {
      id, entityId: body.entityId, connectionId: conn.id, layoutId: layout?.id ?? null, subjectKind: body.subjectKind,
      itemIds: found.subjects.map((s) => s.movementId), fileKey, choice: body.choice, createdBy: session.personId, createdAt: now,
    };
    await insertExport(tx, session.organisationId, row);
    if (body.choice === "mark_as_synced") {
      for (const s of found.subjects) {
        await insertItem(tx, {
          organisationId: session.organisationId, entityId: s.entityId, subjectType: s.kind, subjectId: s.movementId, writtenByArea: "sync", connectionId: conn.id,
          runId: null, operation: "push", state: "exported", idempotencyKey: `${idempotencyKeyOf(s.kind, s.movementId, "push", conn.id)}:${id}`,
          accountingDate: s.date, movedFromDate: null, amount: { cents: s.amountCents, currency: s.currency as V2.Money["currency"] }, errorMessage: null, attempts: 1, by: session.personId,
        });
        await markCodingsSynced(tx, s.codingIds, "file", id, now);
      }
    }
    return { found, row };
  });
  const file = await ctx.ports.files.signedRead({ key: fileKey, fileName: `tramp-export-${now.slice(0, 10)}.csv`, contentType: "text/csv", expiresInSeconds: SIGNED_LINK_SECONDS });
  return { id, file, export: { ...row, state: "exported" as const }, rows: found.subjects.length, totals: totalsByCurrency(found.subjects), leftOut: found.blocked };
}

/** Export history of an entity (4.7). */
export async function listExports(ctx: UseCaseContext, rawQuery: unknown): Promise<{ items: ExportRow[] }> {
  const session = sessionOf(ctx);
  const q = parse(z.object({ entityId: z.string().optional() }).strict(), rawQuery ?? {});
  return { items: await exportsOf(dbOf(ctx).pool, q.entityId ? [q.entityId] : session.entityIds) };
}

/** Reset (SYNC-25): the rows of the export go back to Ready to export; a reset export answers conflict. */
export async function resetExport(ctx: UseCaseContext, exportId: string): Promise<ExportRow> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  await withTransaction(db, async (tx) => {
    const exp = foundOr404(await exportIn(tx, session.entityIds, exportId, true));
    if (exp.state === "reset") throw new ApiFailure("conflict", "this export is already reset");
    await setExportReset(tx, exp.id);
    await tx.query(`UPDATE sync_item SET state = 'marked_unsynced', "by" = $3 WHERE entity_id = $1 AND state = 'exported' AND idempotency_key LIKE '%:' || $2`, [exp.entityId, exp.id, session.personId]);
    // Only what THIS export marked goes back (synced_how file, sync_ref = the export): a row synced since by the port stays.
    await tx.query(
      `UPDATE coding SET state = 'ready', synced_how = NULL, sync_ref = NULL, synced_at = NULL, version = version + 1
        WHERE entity_id = $1 AND state = 'synced' AND synced_how = 'file' AND sync_ref = $2`,
      [exp.entityId, exp.id],
    );
  });
  return foundOr404(await exportIn(db.pool, session.entityIds, exportId));
}
