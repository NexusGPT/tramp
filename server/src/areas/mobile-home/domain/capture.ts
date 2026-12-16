/**
 * The capture (mobile-app.md 5.1): a receipt or invoice sent from the phone, the Mac or the share sheet with no
 * item picked first. Its outcome words (I2) and the moves its requests may make (section 6). Pure.
 */
export type CaptureOutcome = "looking" | "matched" | "pay_back_drafted" | "not_read" | "given_up";
export const CAPTURE_SOURCES = ["home_camera", "share", "camera_roll", "mac_drop"] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];
/** CAPTURE_LOOKING_DAYS (section 7). */
export const CAPTURE_LOOKING_DAYS = 30;
/**
 * DRAFT_RELEASE_MINUTES (docs/CONSTANTS.md, row given to the lead): a capture still drafting a pay-back this long
 * after its tap claimed it is given back (the service stopped during the draft); the next tap or the job does it.
 */
export const DRAFT_RELEASE_MINUTES = 15;

/** I2: one outcome in large type. */
export const OUTCOME_WORDS: Readonly<Record<CaptureOutcome, string>> = {
  matched: "Receipt matched",
  pay_back_drafted: "Pay-back drafted",
  looking: "No matching expense yet. tramp keeps looking for 30 days.",
  not_read: "Saved. Needs an AI key to read it; open it to type the amount.",
  given_up: "No match found in 30 days.",
};

export interface CaptureState { outcome: CaptureOutcome; subjectType: string | null; subjectId: string | null }

/**
 * A pay-back tap claims the capture (pay_back_drafted) before the pay-backs part drafts it, and links the draft after:
 * in between, the capture has no subject yet. Nothing else may move or delete it then, or the draft is left unlinked.
 */
const DRAFTING = "a pay-back is still being drafted from this capture";
export const drafting = (c: CaptureState): boolean => c.outcome === "pay_back_drafted" && c.subjectId === null;

/** "Not this one" (undo) works on a match or a drafted pay-back whose item is not approved or synced yet. */
export function undoRefusal(c: CaptureState, itemSettled: boolean): string | null {
  if (c.outcome !== "matched" && c.outcome !== "pay_back_drafted") return "the capture is not attached to an item";
  if (drafting(c)) return DRAFTING;
  return itemSettled ? "the item is approved or synced" : null;
}
/** Delete works only on a capture attached to no item. */
export function deleteRefusal(c: CaptureState): string | null {
  if (drafting(c)) return DRAFTING;
  return c.subjectId === null ? null : "the capture is attached to an item";
}
/** "Draft a pay-back instead" works only while nothing matched (I2). */
export function payBackRefusal(c: CaptureState): string | null {
  return c.outcome === "looking" || c.outcome === "not_read" ? null : "the capture is already matched or drafted";
}
/** Retry reads and matches again: never on a capture already attached, nor while its pay-back is drafted. */
export function retryRefusal(c: CaptureState): string | null {
  if (c.outcome === "pay_back_drafted") return drafting(c) ? DRAFTING : "a pay-back is drafted from this capture";
  return c.subjectId === null && c.outcome !== "matched" ? null : "the capture is already matched";
}

/** The date tramp stops looking: the service's day of reception plus CAPTURE_LOOKING_DAYS. */
export function lookingUntil(receivedOn: string, days = CAPTURE_LOOKING_DAYS): string {
  const t = Date.parse(`${receivedOn}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
