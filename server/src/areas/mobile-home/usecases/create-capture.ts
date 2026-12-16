import { ApiFailure, type Session } from "../../../ports/index.js";
import { amountCents } from "../domain/amount-text.js";
import { CAPTURE_SOURCES, lookingUntil, OUTCOME_WORDS, type CaptureSource } from "../domain/capture.js";
import { isoDateOf, recheckDetails, type FoundDetail } from "../domain/found-details.js";
import type { CaptureRecord, FindCaptureByClientId, InsertCapture, MatchCapture, MoveCapture, ReadPaymentFacts } from "../ports.js";

export interface CreateCaptureInput {
  clientCaptureId: string;
  source: CaptureSource;
  takenAt: string;
  forPersonId: string | null;
  file: { fileName: string; contentType: string; bytes: Uint8Array; sha256: string };
  target: { subjectType: string; subjectId: string } | null;
  foundDetails: FoundDetail[];
  autoTaken: boolean;
}
export interface CreateCaptureDeps {
  find: FindCaptureByClientId;
  insert: InsertCapture;
  move: MoveCapture;
  payment: ReadPaymentFacts;
  match: MatchCapture;
  storeFile: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>;
  newCaptureId: () => string;
  newDocumentId: () => string;
  /** The storage key of a capture's file, one per (person, client capture id): a retry writes the same key. */
  fileKeyOf: (personId: string, clientCaptureId: string) => string;
  now: string;
  today: string;
  log: (msg: string, facts: Record<string, unknown>) => void;
}
export type CaptureAnswer = CaptureRecord & { words: string };
/** document.source of each capture source (0004's document_source_check). */
const DOCUMENT_SOURCE: Record<CaptureSource, string> = { home_camera: "photo", share: "upload", camera_roll: "camera_roll", mac_drop: "desktop" };

/**
 * POST /v1/captures (createCapture, APP-05, APP-30). Order matters:
 * 1. one capture per (person, client capture id): an offline retry, or a second send at the same moment, returns
 *    the first one; the capture and its document are written together or not at all (high-risk row 3);
 * 2. the phone's boxes are re-checked against the payment it searched, read ONLY inside the caller's entities:
 *    a forged or near detail is dropped and logged, and a payment out of scope drops every detail;
 * 3. the file becomes a document of the searched payment's entity, else of the person's first entity in scope;
 * 4. the capture is written as `looking`, then expenses.md's matching (the expenses.match port) runs on the details
 *    that held; a match inside the caller's entities moves it to `matched`, one outside is refused and logged, so
 *    the answer never names another entity's item (high-risk row 2).
 */
export async function createCapture(session: Session, input: CreateCaptureInput, deps: CreateCaptureDeps): Promise<CaptureAnswer> {
  if (!(CAPTURE_SOURCES as readonly string[]).includes(input.source)) throw new ApiFailure("invalid", `source must be one of ${CAPTURE_SOURCES.join(", ")}`);
  if (input.forPersonId !== null && input.forPersonId !== session.personId) {
    throw new ApiFailure("not_allowed", "a capture for another person needs an acts_for link (security-roles.md SEC-35), not built here");
  }
  const first = await deps.find.execute({ personId: session.personId, clientCaptureId: input.clientCaptureId });
  if (first !== null) return withWords(first);
  const home = [...session.entityIds].sort()[0];
  if (home === undefined) throw new ApiFailure("not_allowed", "the person has no entity in scope");

  const payment = input.target === null ? null : await deps.payment.execute({ ...input.target, entityIds: session.entityIds });
  const check = payment === null ? { kept: [], dropped: input.foundDetails.map((d) => ({ detail: d.detail, value: d.value, why: "no payment in scope to compare with" })), wantedCount: 0, foundCount: 0 } : recheckDetails(input.foundDetails, payment);
  if (check.dropped.length > 0) deps.log("capture.details_dropped", { clientCaptureId: input.clientCaptureId, dropped: check.dropped });

  const fileKey = deps.fileKeyOf(session.personId, input.clientCaptureId);
  await deps.storeFile(fileKey, input.file.bytes, input.file.contentType);
  const capture: CaptureRecord = {
    id: deps.newCaptureId(), organisationId: session.organisationId, entityId: payment?.entityId ?? null,
    personId: session.personId, sentBy: session.personId, documentId: deps.newDocumentId(), fileKey, clientCaptureId: input.clientCaptureId,
    source: input.source, takenAt: input.takenAt, receivedAt: deps.now, outcome: "looking", subjectType: null, subjectId: null,
    lookingUntil: lookingUntil(deps.today), targetSubjectType: payment && input.target ? input.target.subjectType : null,
    targetSubjectId: payment && input.target ? input.target.subjectId : null, foundDetails: check.kept, wantedCount: check.wantedCount,
    foundCount: check.foundCount, autoTaken: input.autoTaken && check.wantedCount > 0 && check.foundCount === check.wantedCount, reader: "apple_on_device",
  };
  const document = { id: capture.documentId, entityId: payment?.entityId ?? home, fileKey, fileName: input.file.fileName, contentType: input.file.contentType, source: DOCUMENT_SOURCE[input.source], personId: session.personId, at: deps.now, sha256: input.file.sha256 };
  if ((await deps.insert.execute(capture, document)) === "duplicate") {
    const winner = await deps.find.execute({ personId: session.personId, clientCaptureId: input.clientCaptureId });
    if (winner === null) throw new ApiFailure("internal", "a duplicate capture was reported but cannot be read back");
    return withWords(winner);
  }

  const value = (d: FoundDetail["detail"]) => check.kept.find((k) => k.detail === d)?.value ?? null;
  const cents = value("amount") === null ? null : amountCents(value("amount") ?? "");
  const raw = await deps.match.execute({ captureId: capture.id, documentId: capture.documentId, amount: cents === null ? null : { cents, currency: "EUR" as const }, date: isoDateOf(value("date") ?? ""), merchant: value("supplier") });
  const match = raw !== null && session.entityIds.includes(raw.entityId) ? raw : null;
  if (raw !== null && match === null) deps.log("capture.match_out_of_scope_refused", { clientCaptureId: input.clientCaptureId });
  if (match === null) return withWords(capture);
  const moved = await deps.move.execute({ id: capture.id, from: "looking", to: "matched", subjectType: match.subjectType, subjectId: match.subjectId, entityId: match.entityId });
  return withWords(moved ? { ...capture, outcome: "matched", subjectType: match.subjectType, subjectId: match.subjectId, entityId: match.entityId } : capture);
}

export function withWords(c: CaptureRecord): CaptureAnswer {
  return { ...c, words: OUTCOME_WORDS[c.outcome] };
}
