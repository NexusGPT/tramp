import type { Entity, IsoDate } from "@tramp/contracts";
import { addDays } from "./calendar.js";

/** An entity's chase rhythm (Rules screen: "Ask again every N days", "Pass to parent finance after M days"). */
export interface ChaseRhythm {
  readonly remindEveryDays: number;
  readonly handOverAfterDays: number;
}

/** docs/CONSTANTS.md C7: DEFAULT_REMIND_EVERY_DAYS. */
export const DEFAULT_REMIND_EVERY_DAYS = 5;
/** docs/CONSTANTS.md C8: DEFAULT_HAND_OVER_AFTER_DAYS. */
export const DEFAULT_HAND_OVER_AFTER_DAYS = 14;

/** The rhythm a new entity starts with (add-entity, seed). */
export const DEFAULT_CHASE_RHYTHM: ChaseRhythm = {
  remindEveryDays: DEFAULT_REMIND_EVERY_DAYS,
  handOverAfterDays: DEFAULT_HAND_OVER_AFTER_DAYS,
};

/** The rhythm stored on an entity. */
export function rhythmOf(entity: Pick<Entity, "chaseRemindEveryDays" | "chaseHandOverAfterDays">): ChaseRhythm {
  return { remindEveryDays: entity.chaseRemindEveryDays, handOverAfterDays: entity.chaseHandOverAfterDays };
}

function assertRhythm(rhythm: ChaseRhythm): void {
  const ok = (n: number) => Number.isInteger(n) && n >= 1;
  if (!ok(rhythm.remindEveryDays) || !ok(rhythm.handOverAfterDays)) {
    throw new RangeError(`chase rhythm needs whole days >= 1: ${JSON.stringify(rhythm)}`);
  }
}

/** The day the item goes to the finance lead: openedOn + handOverAfterDays (docs/CONTRACT.md "### 3"). */
export function handOverDate(openedOn: IsoDate, rhythm: ChaseRhythm): IsoDate {
  assertRhythm(rhythm);
  return addDays(openedOn, rhythm.handOverAfterDays);
}

/**
 * Every reminder day: openedOn + k × remindEveryDays (k = 1, 2, …), strictly before the hand-over day.
 * On the hand-over day the item is handed over instead of reminded.
 * Example: opened 2026-12-01, every 5, hand-over after 14 → 2026-12-06, 2026-12-11 (hand-over 2026-12-15).
 */
export function reminderDates(openedOn: IsoDate, rhythm: ChaseRhythm): IsoDate[] {
  assertRhythm(rhythm);
  const dates: IsoDate[] = [];
  for (let k = 1; k * rhythm.remindEveryDays < rhythm.handOverAfterDays; k += 1) {
    dates.push(addDays(openedOn, k * rhythm.remindEveryDays));
  }
  return dates;
}
