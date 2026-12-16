import { OpenItem } from "@tramp/contracts";
import type { MovementsApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";
import { instant, loadMovement } from "./list-movements.js";
import type { Db } from "./list-movements.js";

type Row = Record<string, unknown>;
const COLUMNS = `o.id, o.entity_id, o.movement_id, o.state, o.opened_on::text AS opened_on, o.asked_date::text AS asked_date, o.reminders_sent,
  o.last_reminded_on::text AS last_reminded_on, o.handed_over_on::text AS handed_over_on, o.reason_code, o.reason_note, o.reason_set_by,
  o.reason_set_at, o.reason_decision, o.reason_decided_by, o.reason_decided_at, o.closed_at, o.closed_by`;

/** A stored open item as the contract's OpenItem (parsed: a row that breaks the contract answers 500, never a guess). */
export function toOpenItem(r: Row): OpenItem {
  return OpenItem.parse({
    id: r.id, entityId: r.entity_id, movementId: r.movement_id, state: r.state, openedOn: r.opened_on, askedDate: r.asked_date ?? null,
    remindersSent: Number(r.reminders_sent), lastRemindedOn: r.last_reminded_on ?? null, handedOverOn: r.handed_over_on ?? null,
    reason:
      r.reason_code === null
        ? null
        : { code: r.reason_code, note: r.reason_note ?? null, setBy: r.reason_set_by ?? null, setAt: instant(r.reason_set_at), decision: r.reason_decision ?? null, decidedBy: r.reason_decided_by ?? null, decidedAt: instant(r.reason_decided_at) },
    closedAt: instant(r.closed_at), closedBy: r.closed_by ?? null,
  });
}

/** The ONE open item of a movement inside the caller's scope (filtered in the query), or null. */
export async function loadOpenItem(q: Db, session: Session, movementId: string, lock = false): Promise<OpenItem | null> {
  const r = await q.query(`SELECT ${COLUMNS} FROM open_item o WHERE o.movement_id = $1 AND o.entity_id = ANY($2::text[])${lock ? " FOR UPDATE" : ""}`, [movementId, session.entityIds]);
  return r.rows[0] ? toOpenItem(r.rows[0] as Row) : null;
}

const conflict = (message: string) => new ApiFailure("conflict", message);

/** The open item as stored after this call's write (a row gone inside our own transaction is a defect: 500). */
export async function reloadOpenItem(q: Db, session: Session, movementId: string): Promise<OpenItem> {
  const item = await loadOpenItem(q, session, movementId);
  if (item === null) throw new ApiFailure("internal", `open item of ${movementId} not found right after its write`);
  return item;
}

/** Locks the movement and its open item for one write; not_found outside the scope. */
async function lockedItem(q: Db, session: Session, movementId: string): Promise<OpenItem | null> {
  if ((await loadMovement(q, session, movementId, true)) === null) throw notFound();
  return loadOpenItem(q, session, movementId, true);
}

/** PUT /v1/movements/{movementId}/reason: 'I have no document': a reason that waits for the finance lead. */
export async function setReason(ctx: UseCaseContext, input: RouteInput<z.infer<typeof MovementsApi.MovementParams>, undefined, z.infer<typeof MovementsApi.SetReasonBody>>): Promise<z.infer<typeof MovementsApi.OpenItemResponse>> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (c) => {
    const item = await lockedItem(c, session, input.params.movementId);
    // a reason is given only while the payment waits for its document; a reason already waiting is decided first
    if (item === null || !["waiting", "late", "handed_over"].includes(item.state)) throw conflict("this payment is not waiting for a document");
    await c.query(
      `UPDATE open_item SET state = 'reason_pending', reason_code = $2, reason_note = $3, reason_set_by = $4, reason_set_at = $5,
         reason_decision = NULL, reason_decided_by = NULL, reason_decided_at = NULL WHERE id = $1 AND entity_id = ANY($6::text[])`,
      [item.id, input.body.code, input.body.note, session.personId, ctx.ports.clock.now(), session.entityIds],
    );
    return { openItem: await reloadOpenItem(c, session, input.params.movementId) };
  });
}

/**
 * POST /v1/movements/{movementId}/reason/decision: The finance lead approves or rejects a reason.
 * approved → closed by the reason (the matched share counts it); rejected → the chase resumes where it stood:
 * handed_over once handed over, late once reminded, else waiting (domain-chase's own states).
 */
export async function decideReason(ctx: UseCaseContext, input: RouteInput<z.infer<typeof MovementsApi.MovementParams>, undefined, z.infer<typeof MovementsApi.DecideReasonBody>>): Promise<z.infer<typeof MovementsApi.OpenItemResponse>> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (c) => {
    const item = await lockedItem(c, session, input.params.movementId);
    if (item === null || item.state !== "reason_pending" || item.reason === null || item.reason.decision !== null) throw conflict("no reason waits for a decision on this payment");
    const now = ctx.ports.clock.now();
    const approved = input.body.decision === "approved";
    const back = item.handedOverOn !== null ? "handed_over" : item.remindersSent > 0 ? "late" : "waiting";
    await c.query(
      `UPDATE open_item SET reason_decision = $2, reason_decided_by = $3, reason_decided_at = $4, state = $5,
         closed_at = $6, closed_by = $7 WHERE id = $1 AND entity_id = ANY($8::text[])`,
      [item.id, input.body.decision, session.personId, now, approved ? "closed" : back, approved ? now : null, approved ? "reason" : null, session.entityIds],
    );
    return { openItem: await reloadOpenItem(c, session, input.params.movementId) };
  });
}
