import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ChaseView, OpenItem } from "@tramp/contracts";
import type { IsoDate } from "@tramp/contracts";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHASE_RHYTHM,
  chaseView,
  decideChase,
  handOverDate,
  reminderDates,
  rhythmOf,
  simulateChase,
} from "../src/domain/chase/index.js";
import type { OutsideChange } from "../src/domain/chase/index.js";

/**
 * SPEC SOURCE: lane domain-chase acceptance (docs/lane-dag.json): "with rhythm 5 days and hand-over 14 days, for an
 * item opened 1 Dec: reminders due 6 and 11 Dec, hand to the finance lead on 15 Dec; a reason or a match stops every
 * later reminder". Every item below is parsed by the contract's OpenItem schema before and after each step.
 */

const RHYTHM = { remindEveryDays: 5, handOverAfterDays: 14 };

function openItem(overrides: Partial<OpenItem> = {}): OpenItem {
  return OpenItem.parse({
    id: "oi_chase0001",
    entityId: "ent_aurore01",
    movementId: "mv_chase0001",
    state: "waiting",
    openedOn: "2026-12-01",
    askedDate: null,
    remindersSent: 0,
    lastRemindedOn: null,
    handedOverOn: null,
    reason: null,
    closedAt: null,
    closedBy: null,
    ...overrides,
  });
}

const matched: OutsideChange = (item, on) => ({ ...item, state: "closed", closedBy: "match", closedAt: `${on}T10:00:00+01:00` });
const reasonGiven: OutsideChange = (item, on) => ({
  ...item,
  state: "reason_pending",
  reason: { code: "lost", note: null, setBy: "per_camille1", setAt: `${on}T10:00:00+01:00`, decision: null, decidedBy: null, decidedAt: null },
});
const reasonRejected: OutsideChange = (item, on) => ({
  ...item,
  state: "late",
  reason: item.reason && { ...item.reason, decision: "rejected", decidedBy: "per_marc0001", decidedAt: `${on}T09:00:00+01:00` },
});

function run(outside: Record<IsoDate, OutsideChange> = {}, rhythm = RHYTHM, start = openItem()) {
  const result = simulateChase(start, rhythm, "2026-12-01", "2026-12-31", outside);
  for (const e of result.events) OpenItem.parse(e.item);
  return { ...result, days: result.events.map((e) => `${e.on} ${e.action}`) };
}

describe("domain-chase", () => {
  it("CHASE-001 opened 1 Dec, every 5, hand-over 14: reminders 6 and 11 Dec, hand-over 15 Dec, nothing after", () => {
    expect(reminderDates("2026-12-01", RHYTHM)).toEqual(["2026-12-06", "2026-12-11"]);
    expect(handOverDate("2026-12-01", RHYTHM)).toBe("2026-12-15");
    const { days, final } = run();
    expect(days).toEqual(["2026-12-06 remind", "2026-12-11 remind", "2026-12-15 hand_over"]);
    expect(final).toMatchObject({ state: "handed_over", remindersSent: 2, lastRemindedOn: "2026-12-11", handedOverOn: "2026-12-15" });
  });

  it("CHASE-002 a match on 8 Dec stops every later reminder and the hand-over", () => {
    const { days, final } = run({ "2026-12-08": matched });
    expect(days).toEqual(["2026-12-06 remind"]);
    expect(final.state).toBe("closed");
    expect(decideChase(final, RHYTHM, "2026-12-20")).toEqual({ action: "none", why: "stopped_by_match" });
  });

  it("CHASE-003 a reason on 7 Dec stops every later reminder and the hand-over, while pending and once approved", () => {
    const { days, final } = run({ "2026-12-07": reasonGiven });
    expect(days).toEqual(["2026-12-06 remind"]);
    expect(decideChase(final, RHYTHM, "2026-12-15")).toEqual({ action: "none", why: "stopped_by_reason" });
    const approved = OpenItem.parse({ ...final, state: "closed", closedBy: "reason", closedAt: "2026-12-09T09:00:00+01:00" });
    expect(decideChase(approved, RHYTHM, "2026-12-15")).toEqual({ action: "none", why: "stopped_by_reason" });
  });

  it("CHASE-004 a rejected reason puts the item back in the chase on its first dates", () => {
    const { days } = run({ "2026-12-07": reasonGiven, "2026-12-09": reasonRejected });
    expect(days).toEqual(["2026-12-06 remind", "2026-12-11 remind", "2026-12-15 hand_over"]);
  });

  it("CHASE-005 waiting until the first reminder day, late from it; a same-day rerun changes nothing", () => {
    for (const day of ["2026-12-01", "2026-12-02", "2026-12-05"]) {
      expect(decideChase(openItem(), RHYTHM, day)).toEqual({ action: "none", why: "not_due" });
    }
    const first = decideChase(openItem(), RHYTHM, "2026-12-06");
    expect(first).toEqual({
      action: "remind",
      dueOn: "2026-12-06",
      patch: { state: "late", remindersSent: 1, lastRemindedOn: "2026-12-06" },
    });
    const after = openItem(first.action === "remind" ? first.patch : {});
    expect(decideChase(after, RHYTHM, "2026-12-06")).toEqual({ action: "none", why: "already_reminded" });
    expect(decideChase(after, RHYTHM, "2026-12-10")).toEqual({ action: "none", why: "already_reminded" });
  });

  it("CHASE-006 a run that missed days sends one reminder for the latest due day, never a burst", () => {
    const decision = decideChase(openItem(), RHYTHM, "2026-12-12");
    expect(decision).toMatchObject({ action: "remind", dueOn: "2026-12-11", patch: { remindersSent: 1 } });
    const after = openItem({ state: "late", remindersSent: 1, lastRemindedOn: "2026-12-12" });
    expect(decideChase(after, RHYTHM, "2026-12-13")).toEqual({ action: "none", why: "already_reminded" });
  });

  it("CHASE-007 a run that first comes after the hand-over day hands over, with no reminder", () => {
    expect(decideChase(openItem(), RHYTHM, "2026-12-20")).toEqual({
      action: "hand_over",
      dueOn: "2026-12-15",
      patch: { state: "handed_over", handedOverOn: "2026-12-20" },
    });
    const handed = openItem({ state: "handed_over", handedOverOn: "2026-12-20" });
    expect(decideChase(handed, RHYTHM, "2026-12-21")).toEqual({ action: "none", why: "already_handed_over" });
  });

  it("CHASE-008 a reminder day that falls on the hand-over day is a hand-over; a rhythm longer than the hand-over sends none", () => {
    expect(reminderDates("2026-12-01", { remindEveryDays: 7, handOverAfterDays: 14 })).toEqual(["2026-12-08"]);
    expect(run({}, { remindEveryDays: 7, handOverAfterDays: 14 }).days).toEqual(["2026-12-08 remind", "2026-12-15 hand_over"]);
    expect(run({}, { remindEveryDays: 20, handOverAfterDays: 14 }).days).toEqual(["2026-12-15 hand_over"]);
  });

  it("CHASE-009 a rule change applies from the next run: a shorter hand-over hands over at once", () => {
    const late = openItem({ state: "late", remindersSent: 1, lastRemindedOn: "2026-12-06" });
    expect(decideChase(late, { remindEveryDays: 5, handOverAfterDays: 7 }, "2026-12-09")).toMatchObject({
      action: "hand_over",
      dueOn: "2026-12-08",
    });
  });

  it("CHASE-010 dates cross months, years and the daylight-saving change by whole calendar days", () => {
    expect(reminderDates("2026-12-28", RHYTHM)).toEqual(["2027-01-02", "2027-01-07"]);
    expect(handOverDate("2026-12-28", RHYTHM)).toBe("2027-01-11");
    expect(reminderDates("2026-03-25", RHYTHM)).toEqual(["2026-03-30", "2026-04-04"]);
    expect(handOverDate("2026-10-20", RHYTHM)).toBe("2026-11-03");
  });

  it("CHASE-011 the default rhythm is every 5 days, hand-over after 14 (CONSTANTS C7, C8); an entity's own rhythm wins", () => {
    expect(DEFAULT_CHASE_RHYTHM).toEqual({ remindEveryDays: 5, handOverAfterDays: 14 });
    expect(rhythmOf({ chaseRemindEveryDays: 3, chaseHandOverAfterDays: 10 })).toEqual({ remindEveryDays: 3, handOverAfterDays: 10 });
  });

  it("CHASE-012 the view of Garage Nordique equals the contract's example chase (paid 17 Oct, today 17 Nov)", () => {
    const example = JSON.parse(
      readFileSync(fileURLToPath(new URL("../../contracts/examples/getMovement.garage-nordique.json", import.meta.url)), "utf8"),
    ) as { chase: unknown };
    const view = chaseView({
      item: openItem({ state: "late", openedOn: "2026-11-06", askedDate: "2026-10-17", remindersSent: 3, lastRemindedOn: "2026-11-16" }),
      rhythm: DEFAULT_CHASE_RHYTHM,
      paidOn: "2026-10-17",
      today: "2026-11-17",
      handOverTo: { id: "per_marc0001", name: "Marc Dumont-Vanderstraeten", initials: "MD" },
    });
    expect(ChaseView.parse(view)).toEqual(example.chase);
  });

  it("CHASE-013 the view after a hand-over keeps its day; after a match or reason no hand-over is shown", () => {
    const marc = { id: "per_marc0001", name: "Marc Dumont-Vanderstraeten", initials: "MD" };
    const base = { rhythm: RHYTHM, paidOn: "2026-11-30", today: "2026-12-20", handOverTo: marc };
    const handed = chaseView({ ...base, item: openItem({ state: "handed_over", handedOverOn: "2026-12-15", remindersSent: 2 }) });
    expect(ChaseView.parse(handed)).toMatchObject({ handOverOn: "2026-12-15", daysLeftBeforeHandOver: null, handOverTo: marc, daysSincePayment: 20 });
    for (const state of ["closed", "reason_pending"] as const) {
      const view = chaseView({ ...base, item: openItem({ state }) });
      expect(ChaseView.parse(view)).toMatchObject({ state, handOverOn: null, daysLeftBeforeHandOver: null, handOverTo: null });
    }
    const overdue = chaseView({ ...base, item: openItem() });
    expect(overdue.daysLeftBeforeHandOver).toBe(0);
  });

  it("CHASE-014 a malformed date or a rhythm below one day is refused, never guessed", () => {
    expect(() => handOverDate("2026-12-1", RHYTHM)).toThrow(RangeError);
    expect(() => reminderDates("2026-12-01", { remindEveryDays: 0, handOverAfterDays: 14 })).toThrow(RangeError);
    expect(() => handOverDate("2026-12-01", { remindEveryDays: 5, handOverAfterDays: 1.5 })).toThrow(RangeError);
  });
});
