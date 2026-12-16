import type { IsoDate, OpenItem } from "@tramp/contracts";
import { addDays } from "./calendar.js";
import { decideChase } from "./decide.js";
import type { ChaseRhythm } from "./rhythm.js";

export interface ChaseEvent {
  readonly on: IsoDate;
  readonly action: "remind" | "hand_over";
  readonly item: OpenItem;
}

/** A change made to the item from outside the chase on a given day (a match, a reason), applied before that day's run. */
export type OutsideChange = (item: OpenItem, on: IsoDate) => OpenItem;

/**
 * Runs the daily chase step for one item over each day from `from` to `to` (both included), applying each patch
 * as the job would, and returns what it did. `outside[day]` applies a person's change before that day's run.
 * Used by the tests and by the lane's real check; the job lane runs `decideChase` itself, once a day.
 */
export function simulateChase(
  start: OpenItem,
  rhythm: ChaseRhythm,
  from: IsoDate,
  to: IsoDate,
  outside: Readonly<Record<IsoDate, OutsideChange>> = {},
): { events: ChaseEvent[]; final: OpenItem } {
  const events: ChaseEvent[] = [];
  let item = start;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const change = outside[day];
    if (change) item = change(item, day);
    const decision = decideChase(item, rhythm, day);
    if (decision.action === "none") continue;
    item = { ...item, ...decision.patch };
    events.push({ on: day, action: decision.action, item });
  }
  return { events, final: item };
}
