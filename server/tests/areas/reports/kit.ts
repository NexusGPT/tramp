import { spawnSync } from "node:child_process";
import { SERVER_DIR, startRig } from "../../high-risk/rig.js";
import type { Answer, Rig } from "../../high-risk/rig.js";

/**
 * The reports tests run on the REAL service (server/src/app.ts with its core hooks) over a scratch database: migrate
 * 0001 to 0003 and the demo seed of 17 Nov 2026 (server/tests/high-risk/rig.ts). Sessions come from `npm run session`.
 * Needs TRAMP_DATABASE_URL (a server the tests may CREATE DATABASE on); without it every case is skipped.
 */
export const DB = process.env.TRAMP_DATABASE_URL;
export const AURORE = "ent_aurore01";
export const LUMEN = "ent_lumen001";
export const COBALT = "ent_cobalt01";

export interface ReportsRig {
  rig: Rig;
  call(who: string, method: string, url: string, body?: unknown): Promise<Answer>;
}

export async function startReportsRig(name: string, people: readonly string[]): Promise<ReportsRig> {
  const rig = await startRig({ name, seed: true });
  const tokens: Record<string, string> = {};
  for (const who of people) {
    const r = spawnSync("npm", ["run", "--silent", "session", "--", who], { cwd: SERVER_DIR, encoding: "utf8", env: { ...process.env, TRAMP_DATABASE_URL: rig.dbUrl ?? "" } });
    if (r.status !== 0) throw new Error(`session ${who}: exit ${r.status} ${r.stderr}`);
    tokens[who] = r.stdout.trim();
  }
  return { rig, call: (who, method, url, body) => rig.call(method, url, { token: tokens[who] ?? "", ...(body === undefined ? {} : { body }) }) };
}

/** The spending-by-entity report every scope test runs. */
export const SPEND_BY_ENTITY = { dataset: "spending", measures: ["sum_amount", "count"], groupBy: ["entity"], chart: "bar" };

/** The body of an answer, typed by the test that reads it. */
export function bodyOf<T>(a: Answer): T {
  return a.body as T;
}

export type Run = {
  rows: Array<{ groups: Array<{ dimension: string; key: string; label: string }>; values: Record<string, { cents: number } | number>; records: number }>;
  total: Record<string, { cents: number } | number>;
  rowCount: number;
  truncated: boolean;
};
