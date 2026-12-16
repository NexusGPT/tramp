/**
 * Seam 1 of version 2 (docs/CONTRACT-V2.md "Seams"): jobs. server/src/areas/<area>/jobs.ts exports
 * `jobs: AreaJob[]`, found by glob (server/src/jobs/index.ts); nobody edits a shared list.
 */
export type AreaCadence = { kind: "daily" } | { kind: "every_minutes"; minutes: number };
export interface AreaRunTime {
  /** Today on the service clock, Europe/Brussels, YYYY-MM-DD. */
  today: string;
  /** Now on the service clock, ISO 8601 with offset. */
  now: string;
}
/** One scheduled run of an area. `name` is '<area>.<what>', unique across areas. */
export interface AreaJob<C = unknown> {
  name: string;
  /** Filled by the loader from the folder name. */
  area: string;
  cadence: AreaCadence;
  run(ctx: C, time: AreaRunTime): Promise<unknown>;
}
