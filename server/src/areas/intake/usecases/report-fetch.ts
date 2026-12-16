import type { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { addDocument } from "../../../usecases/add-document.js";
import type { ReportFetchBody } from "../bodies.js";
import { intakeSql, newIntakeId } from "../store.js";
import { OWN_OPEN_PAYMENTS, merchantOf, requireFetchOn } from "./fetch-gate.js";

/**
 * POST /v1/extension/fetch-tasks/{movementId} (EXT-09, EXT-10): the outcome and the fixed-word steps of one fetch,
 * with the file when fetched. Only the person's OWN payment (the spender of its expense) without a pair: another
 * payment answers not_found, a paired one conflict. A fetched file goes through version 1's add-document (read and
 * checked against the payment, no pair written: H5). Nothing but the file, the outcome and the steps is kept (H4).
 */
export async function reportFetch(ctx: UseCaseContext, movementId: string, body: z.infer<typeof ReportFetchBody>) {
  const session = sessionOf(ctx);
  const sql = intakeSql(dbOf(ctx).pool);
  const { installId } = await requireFetchOn(sql, session);
  const own = (await sql<{ entity_id: string; counterparty: string }>(`${OWN_OPEN_PAYMENTS} AND m.id = $4`, [session.organisationId, session.personId, session.entityIds, movementId]))[0];
  if (own === undefined) {
    const paired = await sql(`SELECT 1 FROM expense e JOIN pair p ON p.movement_id = e.movement_id WHERE e.movement_id = $1 AND e.spender_person_id = $2 AND p.state IN ('sure', 'confirmed')`, [movementId, session.personId]);
    if (paired.length > 0) throw new ApiFailure("conflict", "this payment already has its document");
    throw notFound();
  }
  if ((body.outcome === "fetched") !== (body.file !== undefined)) {
    throw new ApiFailure("invalid", "a file comes with the outcome fetched, and only then", { fields: [{ path: "/body/file", problem: "with fetched only" }] });
  }
  const added = body.file === undefined ? null : await addDocument(ctx, { params: { movementId }, query: undefined, body: { source: "upload", file: body.file } });
  const id = newIntakeId("rcf");
  await sql(
    `INSERT INTO receipt_fetch (id, organisation_id, entity_id, person_id, movement_id, client_install_id, merchant_key, started_at, ended_at, outcome, document_id, steps)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::timestamptz, $10, $11, $12::jsonb)`,
    [id, session.organisationId, own.entity_id, session.personId, movementId, installId, merchantOf(own.counterparty) ?? "unknown", body.startedAt, body.endedAt, body.outcome, added?.document.id ?? null, JSON.stringify(body.steps)],
  );
  return { id, movementId, outcome: body.outcome, documentId: added?.document.id ?? null, check: added?.check ?? null };
}
