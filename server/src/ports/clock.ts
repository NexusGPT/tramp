import type { Clock } from "./connectors.js";
import type { ServerEnv } from "./env.js";

export const TIME_ZONE = "Europe/Brussels";

/** Calendar date in Europe/Brussels for an instant. */
export function brusselsDate(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** ISO 8601 instant with the Europe/Brussels offset, e.g. 2026-11-17T09:12:00+01:00. */
export function brusselsDateTime(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "longOffset",
  }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const zone = get("timeZoneName").replace("GMT", "") || "+00:00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}${zone}`;
}

/**
 * The service clock. With TRAMP_TODAY set (the demo seed: 2026-11-17) 'today' is that date and 'now' is that
 * date at the current Brussels time of day; otherwise the real time.
 */
export function makeClock(env: Pick<ServerEnv, "TRAMP_TODAY">, real: () => Date = () => new Date()): Clock {
  return {
    today: () => env.TRAMP_TODAY ?? brusselsDate(real()),
    now: () => {
      const actual = brusselsDateTime(real());
      return env.TRAMP_TODAY ? `${env.TRAMP_TODAY}${actual.slice(10)}` : actual;
    },
  };
}
