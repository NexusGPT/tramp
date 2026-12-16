import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openDatabase } from "../core/index.js";
import type { CoreDatabase } from "../core/index.js";
import type { AreaJob, Ports, ServerEnv } from "../ports/index.js";
import { consoleJobLog, messageOf, timeOf } from "./context.js";
import type { JobContext, JobLog } from "./context.js";
import { dailyRun } from "./daily.js";
import { mailSearch } from "./mail-search.js";

export { dailyRun } from "./daily.js";
export { bankRead } from "./bank-read.js";
export { chaseRun } from "./chase.js";
export { mailSearch, mailDocumentId } from "./mail-search.js";
export type { JobContext, JobLog, RunTime } from "./context.js";

/** docs/CONSTANTS.md C24: the mailbox search runs every 60 minutes of the service clock; the daily run once per day (C25). */
export const MAIL_SEARCH_EVERY_MINUTES = 60;

/** The area parts of version 2: each server/src/areas/<area>/jobs.ts exports `jobs: AreaJob[]` (docs/CONTRACT-V2.md "Seams"). */
export const AREAS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "areas");

/**
 * Loads every <areasDir>/<area>/jobs.ts, sorted by area name. An area with no jobs.ts has no jobs. A jobs.ts with
 * no `jobs` list, a job with no name, run or cadence, or two jobs of one name across areas is a LOUD error that
 * names the file: a job that silently never runs is the failure this guards against.
 */
export async function loadAreaJobs(areasDir: string = AREAS_DIR): Promise<AreaJob<JobContext>[]> {
  if (!existsSync(areasDir)) return [];
  const out: AreaJob<JobContext>[] = [];
  const seen = new Map<string, string>();
  for (const area of readdirSync(areasDir).sort()) {
    const folder = join(areasDir, area);
    if (!statSync(folder).isDirectory()) continue;
    const file = join(folder, "jobs.ts");
    if (!existsSync(file)) continue;
    const mod = (await import(pathToFileURL(file).href)) as { jobs?: unknown };
    if (!Array.isArray(mod.jobs)) throw new Error(`${file} must export \`jobs\`: an array of AreaJob (server/src/ports/v2)`);
    for (const raw of mod.jobs as Array<Partial<AreaJob<JobContext>>>) {
      const cadence = raw?.cadence;
      const cadenceOk = cadence?.kind === "daily" || (cadence?.kind === "every_minutes" && Number.isInteger(cadence.minutes) && cadence.minutes > 0);
      if (typeof raw?.name !== "string" || raw.name.length === 0 || typeof raw.run !== "function" || !cadenceOk) {
        throw new Error(`${file}: each job needs a name, a run function and a cadence ({kind:"daily"} or {kind:"every_minutes",minutes:N})`);
      }
      const other = seen.get(raw.name);
      if (other !== undefined) throw new Error(`job ${raw.name} is declared twice: ${other} and ${file}`);
      seen.set(raw.name, file);
      out.push({ name: raw.name, area, cadence: cadence as AreaJob["cadence"], run: raw.run });
    }
  }
  return out;
}

/**
 * The area jobs due now, read on the SERVICE CLOCK: a daily job when its last run was on another day (or never),
 * an every-N job when N minutes have passed since its last run, or the clock went back. `last` maps a job name to
 * the instant its last run started. Sorted by name.
 */
export function dueAreaJobs<C>(jobs: readonly AreaJob<C>[], last: ReadonlyMap<string, string>, now: string, today: string): AreaJob<C>[] {
  const at = Date.parse(now);
  return jobs
    .filter((job) => {
      const prev = last.get(job.name);
      if (prev === undefined) return true;
      if (job.cadence.kind === "daily") return prev.slice(0, 10) !== today;
      const since = at - Date.parse(prev);
      return since < 0 || since >= job.cadence.minutes * 60_000;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** How often the scheduler READS the service clock to see what is due. Cheap: a clock read and two comparisons. */
export const SCHEDULE_CHECK_MS = 1_000;

/**
 * The scheduled runs (lane jobs). main.ts calls startJobs once after the service listens; it returns a stop function.
 * What is due is measured on the SERVICE CLOCK (ports.clock, which TRAMP_TODAY or a test may move), never on a timer:
 * a check right after start, then every SCHEDULE_CHECK_MS. A check starts the daily run when the clock's 'today'
 * differs from the last daily run's, and the mailbox search when C24 minutes of clock time have passed since the
 * last one (or the clock went back). A run still going is never started twice; a run that could not start is
 * started by a later check. A clock that jumps (a laptop that slept, a simulated month) catches up at the next check.
 * Boot never waits on any of this: a copy with no database logs that the runs are off and serves on.
 * `db`: the service's own database (server-core's pool); absent, the runs open their own through databaseConfig.
 */
export function startJobs(deps: { env: ServerEnv; ports: Ports; db?: CoreDatabase | null; log?: JobLog; checkEveryMs?: number; areasDir?: string }): () => void {
  const log = deps.log ?? consoleJobLog;
  const ownDatabase = deps.db === undefined;
  const db = deps.db === undefined ? openDatabase(deps.env, (message, err) => log("error", "jobs.database", { message, error: messageOf(err) })) : deps.db;
  if (db === null) {
    log("warn", "jobs.off", { why: "TRAMP_DATABASE_URL is not set: the bank read, mail search, matching and chase runs need the database" });
    return () => undefined;
  }
  const job: JobContext = { db, ports: deps.ports, log };
  let stopped = false;
  let lastDaily: string | null = null;
  let lastMail: number | null = null;
  const running = { daily: false, mail: false };
  const inflight = new Set<Promise<void>>();
  // Area jobs of version 2: loaded once at start; a load error is logged with its file and the v1 runs go on.
  let areaJobs: AreaJob<JobContext>[] = [];
  const areaLast = new Map<string, string>();
  const areaRunning = new Set<string>();
  const areasDir = deps.areasDir ?? AREAS_DIR;
  void loadAreaJobs(areasDir)
    .then((list) => {
      areaJobs = list;
      if (list.length > 0) log("info", "jobs.areas.loaded", { jobs: list.map((j) => j.name) });
    })
    .catch((error: unknown) => log("error", "jobs.areas.load_failed", { error: messageOf(error) }));

  const start = (name: "daily" | "mail", today: string, work: () => Promise<unknown>): void => {
    running[name] = true;
    const p = work()
      .then((outcome) => log("info", `jobs.${name}.done`, { today, outcome }))
      .catch((error: unknown) => log("error", `jobs.${name}.failed`, { error: messageOf(error) }))
      .finally(() => {
        running[name] = false;
        inflight.delete(p);
      });
    inflight.add(p);
  };

  const tick = (): void => {
    if (stopped) return;
    const time = timeOf(deps.ports);
    if (!running.daily && time.today !== lastDaily) {
      lastDaily = time.today;
      start("daily", time.today, () => dailyRun(job, time));
    }
    const at = Date.parse(time.now);
    const sinceMail = lastMail === null ? Number.POSITIVE_INFINITY : at - lastMail;
    if (!running.mail && (sinceMail >= MAIL_SEARCH_EVERY_MINUTES * 60_000 || sinceMail < 0)) {
      lastMail = at;
      start("mail", time.today, () => mailSearch(job, time));
    }
    for (const areaJob of dueAreaJobs(areaJobs.filter((j) => !areaRunning.has(j.name)), areaLast, time.now, time.today)) {
      areaLast.set(areaJob.name, time.now);
      areaRunning.add(areaJob.name);
      const p = areaJob
        .run(job, time)
        .then((outcome) => log("info", `jobs.${areaJob.name}.done`, { today: time.today, outcome }))
        .catch((error: unknown) => log("error", `jobs.${areaJob.name}.failed`, { error: messageOf(error) }))
        .finally(() => {
          areaRunning.delete(areaJob.name);
          inflight.delete(p);
        });
      inflight.add(p);
    }
  };

  queueMicrotask(tick); // the first tick right after start: a copy that boots today reads today
  const every = setInterval(tick, deps.checkEveryMs ?? SCHEDULE_CHECK_MS);
  every.unref?.();

  return () => {
    stopped = true;
    clearInterval(every);
    if (ownDatabase) void Promise.allSettled([...inflight]).then(() => db.close());
  };
}
