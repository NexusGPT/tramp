/**
 * domain-chase: the chase of a payment with no document (PRD R-006, R-007).
 * Pure rules, no I/O: the job lane (job.chase) reads open items, calls decideChase once per item per day,
 * writes the patch, the event log row and the push; get-movement and list-todo call chaseView.
 */
export { addDays, daysBetween } from "./calendar.js";
export {
  DEFAULT_CHASE_RHYTHM,
  DEFAULT_HAND_OVER_AFTER_DAYS,
  DEFAULT_REMIND_EVERY_DAYS,
  handOverDate,
  reminderDates,
  rhythmOf,
} from "./rhythm.js";
export type { ChaseRhythm } from "./rhythm.js";
export { decideChase } from "./decide.js";
export type { ChaseDecision, ChaseIdle, ChasePatch } from "./decide.js";
export { chaseView } from "./view.js";
export type { ChaseViewInput } from "./view.js";
export { simulateChase } from "./simulate.js";
export type { ChaseEvent, OutsideChange } from "./simulate.js";
