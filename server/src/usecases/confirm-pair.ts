import { ReadValues } from "@tramp/contracts";
import type { MovementsApi, TodoItem } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, newId, notFound, sessionOf, withTransaction } from "../core/index.js";
import { chaseView } from "../domain/chase/index.js";
import { candidateTotalEqual, matchRefusals } from "../domain/document-check/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";
import { checkOf, loadDocument, originalAmountOf, supplierOf } from "./get-document-check.js";
import { loadMovement, money } from "./list-movements.js";
import type { Db } from "./list-movements.js";
import { CANDIDATE_SQL, lockedUncertainPair, reloadPair } from "./reject-pair.js";
import { loadOpenItem } from "./set-reason.js";

type MatchResponse = z.infer<typeof MovementsApi.MatchResponse>;
type DocumentRowState = "waiting" | "late" | "handed_over" | "reason_pending";
interface NextRow {
  entity_id: string; entity_name: string; chase_remind_every_days: number; chase_hand_over_after_days: number; id: string; amount_cents: string; date: string;
  counterparty: string; counterparty_iban: string | null; state: DocumentRowState; opened_on: string; asked_date: string | null; reminders_sent: number; handed_over_on: string | null;
}

/**
 * A person decided this movement: every other uncertain candidate of it is rejected by that person, and its open
 * item is closed by the match, in the same transaction as the confirmed pair.
 */
async function closeMovement(c: Db, ctx: UseCaseContext, session: Session, movementId: string, pairId: string, now: string): Promise<MatchResponse> {
  await c.query(`UPDATE pair SET state = 'rejected', confirmed_by = $2, confirmed_at = $3 WHERE movement_id = $1 AND state = 'uncertain' AND entity_id = ANY($4::text[])`, [
    movementId, session.personId, now, session.entityIds,
  ]);
  await c.query(`UPDATE open_item SET state = 'closed', closed_by = 'match', closed_at = $2 WHERE movement_id = $1 AND state <> 'closed' AND entity_id = ANY($3::text[])`, [
    movementId, now, session.entityIds,
  ]);
  return { pair: await reloadPair(c, session, pairId), openItem: await loadOpenItem(c, session, movementId), next: await nextTodo(c, ctx, session, movementId) };
}

/**
 * "Next: Cabinet Alpha, 19 days late": the oldest payment still waiting for its document in the person's scope
 * (row kind "document" of shared number 1, same filter as the contract's query), or null.
 */
async function nextTodo(q: Db, ctx: UseCaseContext, session: Session, doneMovementId: string): Promise<TodoItem | null> {
  const r = await q.query<NextRow>(
    `SELECT o.entity_id, e.name AS entity_name, e.chase_remind_every_days, e.chase_hand_over_after_days, m.id, m.amount_cents, to_char(m.date, 'YYYY-MM-DD') AS date,
            m.counterparty, m.counterparty_iban, o.state, o.opened_on::text AS opened_on, o.asked_date::text AS asked_date, o.reminders_sent, o.handed_over_on::text AS handed_over_on
     FROM open_item o JOIN movement m ON m.id = o.movement_id JOIN entity e ON e.id = o.entity_id
     WHERE o.entity_id = ANY($1::text[]) AND m.id <> $3 AND (o.state IN ('waiting','late') OR ($2 AND o.state IN ('handed_over','reason_pending')))
       AND NOT EXISTS (SELECT 1 FROM duplicate d WHERE d.verdict IS NULL AND d.second_movement_id = o.movement_id)
       AND NOT EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = o.movement_id AND p.state = 'uncertain')
     ORDER BY m.date, m.id LIMIT 1`,
    [session.entityIds, session.access.role === "finance_lead", doneMovementId],
  );
  const row = r.rows[0];
  if (row === undefined) return null;
  const state = row.state;
  const supplier = await supplierOf(q, session.organisationId, { counterparty: row.counterparty, counterpartyIban: row.counterparty_iban });
  const chase = chaseView({
    item: { state, openedOn: row.opened_on, askedDate: row.asked_date, remindersSent: Number(row.reminders_sent), handedOverOn: row.handed_over_on },
    rhythm: { remindEveryDays: row.chase_remind_every_days, handOverAfterDays: row.chase_hand_over_after_days },
    paidOn: row.date, today: ctx.ports.clock.today(), handOverTo: null,
  });
  return {
    kind: "document", entity: { id: row.entity_id, name: row.entity_name }, supplier: { id: supplier?.id ?? null, name: supplier?.name ?? row.counterparty },
    amount: money(row.amount_cents), movementId: row.id, paidOn: row.date, state, daysSincePayment: chase.daysSincePayment, daysLeftBeforeHandOver: chase.daysLeftBeforeHandOver,
  };
}

/**
 * POST /v1/movements/{movementId}/match: Match and close, or Accept and match: one confirmed pair, the open item closed.
 * The check is recomputed here from the stored read, never taken from the phone. A differing supplier or total is
 * never accepted, at most ONE detail may differ, and that one must be in acceptDifferences (empty for Match and
 * close); else `invalid` naming each refused detail and nothing is written (HR-02; review issue I5f2941).
 */
export async function matchMovement(ctx: UseCaseContext, input: RouteInput<z.infer<typeof MovementsApi.MovementParams>, undefined, z.infer<typeof MovementsApi.MatchBody>>): Promise<MatchResponse> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (c) => {
    const mv = await loadMovement(c, session, input.params.movementId, true);
    if (mv === null) throw notFound();
    const doc = await loadDocument(c, session, input.body.documentId, mv.entityId);
    if (doc === null) throw notFound();
    if (mv.state === "matched" || mv.state === "no_document_needed") throw new ApiFailure("conflict", "this payment is already matched or closed");
    if (mv.direction === "in") throw new ApiFailure("conflict", "money that came in needs no document");
    const check = await checkOf(c, session, mv, doc.read);
    const refused = matchRefusals(check, input.body.acceptDifferences);
    if (refused.length > 0) {
      throw new ApiFailure("invalid", `the document differs from the payment on: ${refused.map((r) => r.detail).join(", ")}`, {
        fields: refused.map((r) => ({ path: "acceptDifferences", problem: r.problem })),
      });
    }
    const taken = await c.query(`SELECT 1 FROM pair WHERE document_id = $1 AND movement_id <> $2 AND state IN ('sure','confirmed') AND entity_id = ANY($3::text[])`, [doc.id, mv.id, session.entityIds]);
    if ((taken.rowCount ?? 0) > 0) throw new ApiFailure("conflict", "this document is already matched to another payment");
    const rule = check.differs.length === 0 ? "four details match" : `${check.equalCount} of 4 details match; accepted as document mistakes: ${check.differs.join(", ")}`;
    const now = ctx.ports.clock.now();
    const saved = await c.query<{ id: string }>(
      `INSERT INTO pair (id, entity_id, movement_id, document_id, rule, state, confirmed_by, confirmed_at, created_at, candidate_group)
       VALUES ($1, $2, $3, $4, $5, 'confirmed', $6, $7, $7, NULL)
       ON CONFLICT (movement_id, document_id) DO UPDATE SET state = 'confirmed', rule = EXCLUDED.rule, confirmed_by = EXCLUDED.confirmed_by,
         confirmed_at = EXCLUDED.confirmed_at, candidate_group = NULL RETURNING id`,
      [newId("pair"), mv.entityId, mv.id, doc.id, rule, session.personId, now],
    );
    return closeMovement(c, ctx, session, mv.id, saved.rows[0]?.id ?? "", now);
  });
}

/**
 * POST /v1/pairs/{pairId}/confirm: Confirm an uncertain pair proposed by tramp (its whole candidate); the others of the
 * movement are rejected. The candidate's document totals must add up to the payment to the cent, else `invalid`
 * naming the total and nothing is written (C29 "uncertain" pairs are refused too).
 */
export async function confirmPair(ctx: UseCaseContext, input: RouteInput<z.infer<typeof MovementsApi.PairParams>, undefined, undefined>): Promise<MatchResponse> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (c) => {
    const { pair, movement } = await lockedUncertainPair(c, session, input.params.pairId);
    if (movement.state === "matched" || movement.state === "no_document_needed") throw new ApiFailure("conflict", "this payment is already matched or closed");
    const docs = await c.query<{ read: unknown }>(`SELECT d.read FROM pair p JOIN document d ON d.id = p.document_id AND d.entity_id = p.entity_id WHERE p.movement_id = $1
       AND (p.id = $2 OR (p.candidate_group IS NOT NULL AND p.candidate_group = $3)) AND p.state = 'uncertain' AND p.entity_id = ANY($4::text[])`, [pair.movementId, pair.id, pair.candidateGroup, session.entityIds]);
    // a candidate in another currency adds up against the bank's original amount only (multi-entity.md rule 8)
    const original = await originalAmountOf(c, session, pair.movementId);
    if (!candidateTotalEqual(docs.rows.map((r) => ReadValues.nullable().parse(r.read ?? null)?.total ?? null), movement.amount, original)) {
      throw new ApiFailure("invalid", "the document differs from the payment on: total", { fields: [{ path: "total", problem: "total differs: a proposed pair is confirmed only when the document total equals the payment to the cent" }] });
    }
    const now = ctx.ports.clock.now();
    await c.query(`UPDATE pair SET state = 'confirmed', confirmed_by = $4, confirmed_at = $5 WHERE ${CANDIDATE_SQL} AND state = 'uncertain' AND entity_id = ANY($6::text[])`, [
      pair.movementId, pair.id, pair.candidateGroup, session.personId, now, session.entityIds,
    ]);
    return closeMovement(c, ctx, session, pair.movementId, pair.id, now);
  });
}
