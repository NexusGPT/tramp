import type { ChaseView, IsoDate, OpenItem, PersonRef } from "@tramp/contracts";
import { daysBetween } from "./calendar.js";
import { handOverDate } from "./rhythm.js";
import type { ChaseRhythm } from "./rhythm.js";

export interface ChaseViewInput {
  readonly item: Pick<OpenItem, "state" | "openedOn" | "askedDate" | "remindersSent" | "handedOverOn">;
  readonly rhythm: ChaseRhythm;
  /** The movement's date (the day the money left). */
  readonly paidOn: IsoDate;
  readonly today: IsoDate;
  /** The finance lead the item goes (or went) to; picked by the caller, null when the organisation has none. */
  readonly handOverTo: PersonRef | null;
}

/**
 * The chase as Payment and To do show it (`ChaseView`, docs/CONTRACT.md "### 3. Other numbers").
 * - waiting / late: the hand-over day still ahead; days left = hand-over day − today, never below 0.
 * - handed_over: the day it was handed over; no days left.
 * - reason_pending / closed: no hand-over ahead (a reason or a match stopped the chase).
 */
export function chaseView(input: ChaseViewInput): ChaseView {
  const { item, rhythm, paidOn, today } = input;
  const base = {
    state: item.state,
    daysSincePayment: Math.max(0, daysBetween(paidOn, today)),
    askedDate: item.askedDate,
    remindersSent: item.remindersSent,
  };
  if (item.state === "waiting" || item.state === "late") {
    const handOverOn = handOverDate(item.openedOn, rhythm);
    return {
      ...base,
      handOverOn,
      daysLeftBeforeHandOver: Math.max(0, daysBetween(today, handOverOn)),
      handOverTo: input.handOverTo,
    };
  }
  if (item.state === "handed_over") {
    return {
      ...base,
      handOverOn: item.handedOverOn ?? handOverDate(item.openedOn, rhythm),
      daysLeftBeforeHandOver: null,
      handOverTo: input.handOverTo,
    };
  }
  return { ...base, handOverOn: null, daysLeftBeforeHandOver: null, handOverTo: null };
}
