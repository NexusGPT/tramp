import type { IsoDate, IsoDateTime } from "@tramp/contracts";
import { appendEvent } from "../core/index.js";
import type { CoreDatabase } from "../core/index.js";
import type { Ports } from "../ports/index.js";

/**
 * What every scheduled run takes. A run has no session: it works across the organisations of this copy, and EVERY
 * query it makes is scoped to the one entity (or organisation) it is processing at that moment.
 */
export interface JobContext {
  db: CoreDatabase;
  ports: Ports;
  log: JobLog;
}

/** 'today' and 'now' read ONCE when a run starts (the clock may move while the run waits on I/O). */
export interface RunTime {
  today: IsoDate;
  now: IsoDateTime;
}

export type JobLog = (level: "info" | "warn" | "error", event: string, fields: Record<string, unknown>) => void;

/** One JSON line per event; an error line carries the real message, never a generic status. */
export const consoleJobLog: JobLog = (level, event, fields) => {
  console[level](JSON.stringify({ level, event, ...fields }));
};

export function timeOf(ports: Ports): RunTime {
  return { today: ports.clock.today(), now: ports.clock.now() };
}

/** The real message of anything thrown. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/**
 * The event-log row of a scheduled run (docs/DIGEST.md: action `job.<name>`, person null). A failed insert is
 * logged, never thrown: the run's own writes are already saved and the log line carries the database's message.
 */
export async function jobEvent(
  job: JobContext,
  row: { organisationId: string; action: string; recordId: string; at: IsoDateTime; detail: Record<string, string | number | boolean | null> },
): Promise<void> {
  try {
    await appendEvent(job.db, { ...row, personId: null });
  } catch (error) {
    job.log("error", "job.event_log_failed", { action: row.action, recordId: row.recordId, error: messageOf(error) });
  }
}
