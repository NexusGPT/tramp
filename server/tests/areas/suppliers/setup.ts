import { openDatabase } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import type { JobContext } from "../../../src/jobs/context.js";
import { startRig } from "../../high-risk/rig.js";
import type { Rig, RigOptions } from "../../high-risk/rig.js";

/**
 * The supplier part's test rig: the REAL service (high-risk rig: buildApp, the real route files, the real core) on
 * its own scratch database, migrated and seeded with the demo of 17 Nov 2026. Needs TRAMP_DATABASE_URL (a Postgres
 * to create the scratch database on). Migrations 0001 to 0004 hold every store this part uses.
 */

export interface SupRig {
  rig: Rig;
  db: CoreDatabase;
  /** The job context of the area jobs (server/src/jobs/context.ts), on the scratch database. */
  job: JobContext;
  jobLog: Array<{ level: string; event: string; fields: Record<string, unknown> }>;
  close(): Promise<void>;
}

export async function startSupRig(opts: Pick<RigOptions, "name" | "fixtures" | "clock">): Promise<SupRig> {
  const rig = await startRig({ name: opts.name, seed: true, ...(opts.fixtures ? { fixtures: opts.fixtures } : {}), ...(opts.clock ? { clock: opts.clock } : {}) });
  if (!rig.dbUrl) throw new Error(`no scratch database: set TRAMP_DATABASE_URL (setup: ${rig.setupLog.join(" | ")})`);
  const seeded = rig.setupLog.find((l) => l.startsWith("npm run seed"));
  if (!seeded?.includes("exit 0")) throw new Error(`the demo seed did not load: ${seeded ?? "no seed line"}`);
  const db = openDatabase({ TRAMP_DATABASE_URL: rig.dbUrl }, (m, e) => console.error(m, e));
  if (db === null) throw new Error("openDatabase answered null");
  const jobLog: SupRig["jobLog"] = [];
  const job: JobContext = { db, ports: rig.ports, log: (level, event, fields) => jobLog.push({ level, event, fields }) };
  return {
    rig,
    db,
    job,
    jobLog,
    close: async () => {
      await db.close();
      await rig.close();
    },
  };
}

/** One cell of a query on the scratch database (a test's control read). */
export function cell(rig: Rig, query: string): string {
  const v = rig.sql(query)[0]?.[0];
  if (v === undefined) throw new Error(`no row for ${query}`);
  return v;
}

/** A Postgres text[] cell read back as a list. */
export function textArray(value: string): string[] {
  const inner = value.replace(/^\{|\}$/g, "");
  return inner === "" ? [] : inner.split(",").map((s) => s.replace(/^"|"$/g, ""));
}
