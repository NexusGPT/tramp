import { ApiFailure, areaPort, type Session } from "../../../ports/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { amountCents } from "../domain/amount-text.js";
import { DRAFT_RELEASE_MINUTES, deleteRefusal, drafting, payBackRefusal, retryRefusal, undoRefusal } from "../domain/capture.js";
import { isoDateOf, type FoundDetail } from "../domain/found-details.js";
import { captureById, claimForPayBack, deleteLooseCapture, moveCapture, oneTapAtATime, releaseStaleDrafts, setDraftedPayBack } from "../adapters/capture-store-pg.js";
import type { MatchCapture } from "../ports.js";
import { withWords, type CaptureAnswer } from "./create-capture.js";

/**
 * The four moves of a capture after it was sent (mobile-app.md 6.1): retry, draft a pay-back, undo, delete.
 * One function per request; each reads the capture, asks its domain rule, then writes guarded by the outcome it
 * read (a second tap answers 409 conflict). The core's scope resolver has already checked the caller may see it.
 */
const conflict = (why: string) => new ApiFailure("conflict", why);
/** pay_back.state of 0003 once the pay-back is approved (draft, pending, rejected and cancelled are not settled). */
const SETTLED_PAY_BACK = "'approved', 'in_batch', 'handed_to_bank_app', 'paid', 'paid_elsewhere', 'failed'";
/**
 * A capture is changed only by its own person (mobile-app.md 5.1: a finance lead of its entity READS it once
 * matched, never changes it). Any other caller gets not_found, the same answer as an absent id.
 */
async function load(db: CoreDatabase, session: Session, id: string) {
  const c = await captureById(db, { id, organisationId: session.organisationId });
  if (c === null || c.personId !== session.personId) throw new ApiFailure("not_found", "We could not find this.");
  // a draft the service left behind (stopped during the draft) is given back by the next tap once it is old enough
  if (drafting(c) && (await releaseStaleDrafts(db, { id: c.id, minutes: DRAFT_RELEASE_MINUTES })).length === 1) return load(db, session, id);
  return c;
}
const facts = (found: readonly FoundDetail[]) => {
  const v = (d: FoundDetail["detail"]) => found.find((k) => k.detail === d)?.value ?? null;
  const cents = amountCents(v("amount") ?? "");
  return { amount: cents === null ? null : { cents, currency: "EUR" as const }, date: isoDateOf(v("date") ?? ""), merchant: v("supplier") };
};

const BUSY = "another tap on this capture is still running";

/**
 * POST /v1/captures/{captureId}/retry: match again (EXP-02); never on a capture already attached. The tap first takes
 * the capture's one-tap lock and reads it again (guard first, as the pay-back tap): a second tap meanwhile answers
 * 409 without asking expenses.match, so the matcher never attaches the document twice.
 */
export async function retryCapture(db: CoreDatabase, session: Session, id: string, match: MatchCapture): Promise<CaptureAnswer> {
  const first = await load(db, session, id);
  const refused = retryRefusal(first);
  if (refused !== null) throw conflict(refused);
  const tap = await oneTapAtATime(db, id, async () => {
    const c = await load(db, session, id);
    const why = retryRefusal(c);
    if (why !== null) throw conflict(why);
    const raw = await match.execute({ captureId: c.id, documentId: c.documentId, ...facts(c.foundDetails) });
    const m = raw !== null && session.entityIds.includes(raw.entityId) ? raw : null;
    if (m === null) return withWords(c);
    if (!(await moveCapture(db, { id: c.id, from: c.outcome, to: "matched", subjectType: m.subjectType, subjectId: m.subjectId, entityId: m.entityId }))) throw conflict("the capture changed meanwhile");
    return withWords(await load(db, session, id));
  });
  if (tap.busy) throw conflict(BUSY);
  return tap.value;
}

/**
 * POST /v1/captures/{captureId}/pay-back: "Draft a pay-back instead" through reimbursements.md (payBacks port). The
 * tap takes the capture's one-tap lock, then CLAIMS the capture (a guarded move to pay_back_drafted), then asks for
 * the draft: a second tap at the same moment answers 409 without a second draft (the lock, and the claim behind it).
 * While the draft runs, undo, retry and delete refuse the capture. A failed draft gives the capture back.
 */
export async function draftPayBackFromCapture(db: CoreDatabase, session: Session, id: string, log: (msg: string, facts: Record<string, unknown>) => void = () => undefined): Promise<CaptureAnswer & { payBackId: string }> {
  const port = areaPort("payBacks");
  const first = await load(db, session, id);
  const refused = payBackRefusal(first);
  if (refused !== null) throw conflict(refused);
  const tap = await oneTapAtATime(db, id, async () => {
    const c = await load(db, session, id);
    const why = payBackRefusal(c);
    if (why !== null) throw conflict(why);
    if (!(await claimForPayBack(db, { id: c.id, from: c.outcome, organisationId: session.organisationId, personId: session.personId }))) throw conflict("the capture changed meanwhile");
    let payBackId: string;
    try {
      ({ payBackId } = await port.draftFromReceipt({ session, captureId: c.id, documentId: c.documentId, ...facts(c.foundDetails) }));
    } catch (error) {
      // the draft failed: the capture goes back to what it was, so the person can retry or draft again
      await moveCapture(db, { id: c.id, from: "pay_back_drafted", to: c.outcome, subjectType: c.subjectType, subjectId: c.subjectId, entityId: null });
      throw error;
    }
    // undo, retry and delete refuse a capture whose draft is running (domain/capture.ts DRAFTING), so the link lands;
    // if anything still moved it, the tap never answers 200 for a pay-back the capture does not hold
    if (!(await setDraftedPayBack(db, { id: c.id, payBackId }))) {
      log("capture.pay_back_unlinked", { captureId: c.id, payBackId });
      throw new ApiFailure("internal", `the pay-back ${payBackId} was drafted but the capture changed meanwhile`);
    }
    return { ...withWords(await load(db, session, id)), payBackId };
  });
  if (tap.busy) throw conflict(BUSY);
  return tap.value;
}

/** POST /v1/captures/{captureId}/undo: "Not this one" while the item is not approved or synced. */
export async function undoCaptureMatch(db: CoreDatabase, session: Session, id: string): Promise<CaptureAnswer> {
  const c = await load(db, session, id);
  const settled = c.subjectType === "expense"
    ? (await db.pool.query(`SELECT 1 FROM expense WHERE id = $1 AND (state IN ('approved', 'closed') OR synced_at IS NOT NULL)`, [c.subjectId])).rowCount !== 0
    : c.subjectType === "pay_back"
      ? (await db.pool.query(`SELECT 1 FROM pay_back WHERE id = $1 AND (state IN (${SETTLED_PAY_BACK}) OR approved_at IS NOT NULL)`, [c.subjectId])).rowCount !== 0
      : false;
  const why = undoRefusal(c, settled);
  if (why !== null) throw conflict(why);
  if (!(await moveCapture(db, { id: c.id, from: c.outcome, to: "looking", subjectType: null, subjectId: null, entityId: null }))) throw conflict("the capture changed meanwhile");
  return withWords(await load(db, session, id));
}

/** DELETE /v1/captures/{captureId}: only a capture attached to no item; its loose document goes with it. */
export async function deleteCapture(db: CoreDatabase, session: Session, id: string): Promise<{ deleted: true; id: string }> {
  const c = await load(db, session, id);
  const why = deleteRefusal(c);
  if (why !== null) throw conflict(why);
  if (!(await deleteLooseCapture(db, { id, from: c.outcome }))) throw conflict("the capture changed meanwhile");
  return { deleted: true, id };
}
