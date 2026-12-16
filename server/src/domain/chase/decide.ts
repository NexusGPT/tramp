import type { IsoDate, OpenItem } from "@tramp/contracts";
import { handOverDate, reminderDates } from "./rhythm.js";
import type { ChaseRhythm } from "./rhythm.js";

/** The open-item fields a chase step writes. */
export type ChasePatch = Partial<Pick<OpenItem, "state" | "remindersSent" | "lastRemindedOn" | "handedOverOn">>;

/** Why a step did nothing. */
export type ChaseIdle =
  | "stopped_by_match" // closed by a match
  | "stopped_by_reason" // a reason was given (pending or approved), or closed by a reason
  | "already_handed_over"
  | "not_due" // no reminder or hand-over day reached yet
  | "already_reminded"; // the latest due reminder was already sent (same-day rerun, or a skipped day caught up)

export type ChaseDecision =
  | { readonly action: "none"; readonly why: ChaseIdle }
  | { readonly action: "remind"; readonly dueOn: IsoDate; readonly patch: ChasePatch }
  | { readonly action: "hand_over"; readonly dueOn: IsoDate; readonly patch: ChasePatch };

type ChasedItem = Pick<
  OpenItem,
  "state" | "openedOn" | "remindersSent" | "lastRemindedOn" | "handedOverOn" | "reason" | "closedBy"
>;

/** A match or a reason stops the chase for good; a rejected reason puts the item back in the chase. */
function stopOf(item: ChasedItem): ChaseIdle | null {
  if (item.closedBy === "match") return "stopped_by_match";
  if (item.closedBy === "reason") return "stopped_by_reason";
  if (item.state === "closed") return item.reason ? "stopped_by_reason" : "stopped_by_match";
  if (item.state === "reason_pending") return "stopped_by_reason";
  if (item.reason && item.reason.decision !== "rejected") return "stopped_by_reason";
  if (item.state === "handed_over" || item.handedOverOn !== null) return "already_handed_over";
  return null;
}

/**
 * The one chase step for one open item on `today` (the daily job.chase run calls it once per item).
 * - On or after the hand-over day: hand to the finance lead (state handed_over); no reminder that day or after.
 * - Else, when a reminder day has come and it was not yet reminded for it: one reminder (state late).
 *   A run that missed days sends ONE reminder for the latest due day, never a burst.
 * - Rerunning on the same day changes nothing (idempotent): the reminder is keyed on lastRemindedOn.
 * The rhythm is read at each step, so a rule change applies to open items from the next run.
 */
export function decideChase(item: ChasedItem, rhythm: ChaseRhythm, today: IsoDate): ChaseDecision {
  const stop = stopOf(item);
  if (stop) return { action: "none", why: stop };

  const handOverOn = handOverDate(item.openedOn, rhythm);
  if (today >= handOverOn) {
    return { action: "hand_over", dueOn: handOverOn, patch: { state: "handed_over", handedOverOn: today } };
  }

  const due = reminderDates(item.openedOn, rhythm).filter((d) => d <= today);
  const latest = due.at(-1);
  if (latest === undefined) return { action: "none", why: "not_due" };
  if (item.lastRemindedOn !== null && item.lastRemindedOn >= latest) return { action: "none", why: "already_reminded" };

  return {
    action: "remind",
    dueOn: latest,
    patch: { state: "late", remindersSent: item.remindersSent + 1, lastRemindedOn: today },
  };
}
