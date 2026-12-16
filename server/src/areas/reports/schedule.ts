import { z } from "zod";
import { brusselsDateTime } from "../../ports/clock.js";
import { EXPORT_MIN_INTERVAL_HOURS } from "./constants.js";

/**
 * The schedule of a scheduled export (REP-21; section 7 "Exports"): times are Europe/Brussels. A run due in the hour
 * skipped by summer time runs at the next valid minute; a time that occurs twice in the repeated autumn hour runs
 * once (the first). `cron` is in the spec but not built by this part: it is refused as not_built (handoff).
 */
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const Schedule = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("daily"), time: Time }).strict(),
  z.object({ kind: z.literal("weekdays"), time: Time }).strict(),
  z.object({ kind: z.literal("weekly"), days: z.array(z.number().int().min(1).max(7)).min(1).max(7), time: Time }).strict(),
  z.object({ kind: z.literal("monthly"), day: z.number().int().min(1).max(28), time: Time }).strict(),
  z.object({ kind: z.literal("every_hours"), interval: z.number().int().min(EXPORT_MIN_INTERVAL_HOURS).max(168) }).strict(),
  z.object({ kind: z.literal("on_demand") }).strict(),
  z.object({ kind: z.literal("cron"), cron: z.string().min(1).max(120) }).strict(),
]);
export type Schedule = z.infer<typeof Schedule>;

const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** ISO weekday of a date: Monday 1 to Sunday 7. */
const weekday = (date: string): number => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

/**
 * The instant of a Brussels wall time. With two offsets possible (the repeated hour) the earlier instant; with none
 * (the skipped hour) the next valid minute.
 */
export function brusselsInstant(date: string, time: string): string {
  let [h, m] = time.split(":").map(Number) as [number, number];
  for (let guard = 0; guard < 120; guard += 1) {
    const hh = String(h).padStart(2, "0");
    const mm = String(m).padStart(2, "0");
    for (const offset of ["+02:00", "+01:00"]) {
      const at = new Date(`${date}T${hh}:${mm}:00${offset}`);
      if (brusselsDateTime(at).slice(0, 16) === `${date}T${hh}:${mm}`) return brusselsDateTime(at);
    }
    m += 1;
    if (m === 60) [h, m] = [h + 1, 0];
  }
  throw new Error(`no Brussels instant for ${date} ${time}`);
}

/** The first due instant strictly after `after` (an ISO instant), or null for on_demand. */
export function nextDue(s: Schedule, after: string): string | null {
  if (s.kind === "on_demand") return null;
  if (s.kind === "cron") throw new Error("nextDue: cron is refused before it is stored");
  const afterMs = Date.parse(after);
  if (s.kind === "every_hours") return brusselsDateTime(new Date(afterMs + s.interval * 3_600_000));
  const startDate = brusselsDateTime(new Date(afterMs)).slice(0, 10);
  for (let i = 0; i < 400; i += 1) {
    const date = addDays(startDate, i);
    const day = weekday(date);
    const fits =
      s.kind === "daily" ||
      (s.kind === "weekdays" && day <= 5) ||
      (s.kind === "weekly" && s.days.includes(day)) ||
      (s.kind === "monthly" && Number(date.slice(8, 10)) === s.day);
    if (!fits) continue;
    const at = brusselsInstant(date, s.time);
    if (Date.parse(at) > afterMs) return at;
  }
  throw new Error("nextDue: no due date within 400 days");
}
