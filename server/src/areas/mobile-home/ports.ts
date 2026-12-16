import type { V2 } from "@tramp/contracts";
import type { CaptureOutcome, CaptureSource } from "./domain/capture.js";
import type { FoundDetail, PaymentFacts } from "./domain/found-details.js";

/**
 * The ports of the mobile-home area, one method each (`execute`). The use cases depend on these only; the
 * Postgres adapters live in ./adapters, and a test hands in its own. Matching (EXP-02) and the pay-back draft come
 * from other areas through the shared area ports (`expenses.match`, `payBacks.draftFromReceipt`); while one is not
 * registered, the route that needs it answers 501 naming it, before anything is written.
 */
export interface CaptureRecord {
  id: string;
  organisationId: string;
  entityId: string | null;
  personId: string;
  sentBy: string;
  documentId: string;
  fileKey: string;
  clientCaptureId: string;
  source: CaptureSource;
  takenAt: string;
  receivedAt: string;
  outcome: CaptureOutcome;
  subjectType: string | null;
  subjectId: string | null;
  lookingUntil: string;
  targetSubjectType: string | null;
  targetSubjectId: string | null;
  foundDetails: FoundDetail[];
  wantedCount: number;
  foundCount: number;
  autoTaken: boolean;
  reader: string;
}

export interface FindCaptureByClientId { execute(q: { personId: string; clientCaptureId: string }): Promise<CaptureRecord | null> }
/** The capture's file as a document of one entity (version 1's document row; the capture keeps its id). */
export interface CaptureDocument { id: string; entityId: string; fileKey: string; fileName: string; contentType: string; source: string; personId: string; at: string; sha256: string }
/**
 * Writes one capture and its document together, or nothing: "duplicate" when (person, client capture id) already
 * exists, so an offline retry or a second simultaneous send leaves one capture AND one document.
 */
export interface InsertCapture { execute(c: CaptureRecord, d: CaptureDocument): Promise<"inserted" | "duplicate"> }
/** A new outcome, guarded by the outcome the caller read: false when another tap changed it first. */
export interface MoveCapture { execute(q: { id: string; from: CaptureOutcome; to: CaptureOutcome; subjectType: string | null; subjectId: string | null; entityId: string | null }): Promise<boolean> }
/** The payment the phone searched, read only inside the caller's entities; null when absent or out of scope. */
export interface ReadPaymentFacts { execute(q: { subjectType: string; subjectId: string; entityIds: readonly string[] }): Promise<(PaymentFacts & { entityId: string }) | null> }
/** A match found by expenses.md's EXP-02, described inside the caller's entities. */
export interface CaptureMatch { subjectType: "expense"; subjectId: string; entityId: string; supplier: string; amountCents: number; date: string }
/** EXP-02 of expenses.md (the `expenses.match` area port): the item in scope this receipt belongs to, or null. */
export interface MatchCapture {
  execute(q: { captureId: string; documentId: string; amount: V2.Money | null; date: string | null; merchant: string | null }): Promise<CaptureMatch | null>;
}
