import { spawnSync } from "node:child_process";
import { expect } from "vitest";
import { expectStatus, SERVER_DIR, startRig } from "../../high-risk/rig.js";
import type { Answer, Rig } from "../../high-risk/rig.js";

/**
 * The People and roles tests run the REAL service (buildApp, every route file, server-core) on a scratch database with
 * the demo seed of 17 Nov 2026 (tests/high-risk/rig.ts). Seed people sign in through `npm run session`, like the
 * journeys; invited people sign in with the code of the local mail sink (rig.signIn). The person columns and role
 * links are the real ones of migrations 0003 and 0004. Needs TRAMP_DATABASE_URL.
 */
export const DB = process.env.TRAMP_DATABASE_URL;
/**
 * The database tests skip ONLY when TRAMP_DATABASE_URL is absent, and say so on the run's output. Set (even to an empty
 * value), they run, and a scratch database that does not come up is a red (startRolesRig), never a skip.
 */
export const NO_DB = DB === undefined;
if (NO_DB) console.warn("security-roles: TRAMP_DATABASE_URL is not set: the database tests of this part are SKIPPED, not passed");
export const DELVAUX = "bill_dt2026118";
export const AURORE = "ent_aurore01";
export const LUMEN = "ent_lumen001";
export const COBALT = "ent_cobalt01";
export const CAMILLE = "per_camille1";
export const MARC = "per_marc0001";
export const SOFIA = "per_sofia001";
export const ACCOUNTANT = "per_account1";

export interface RolesRig {
  rig: Rig;
  tokens: Record<string, string>;
  call(who: string, method: string, url: string, body?: unknown): Promise<Answer>;
  /** The body of a 2xx answer, failing with the service's own words otherwise. */
  ok<T>(who: string, method: string, url: string, body?: unknown, status?: number): Promise<T>;
  /** Signs an invited person in with the code of the mail sink; the token is kept under `who`. */
  signInAs(who: string, email: string): Promise<string>;
  roleId(name: string): string;
}

export async function startRolesRig(name: string, people: string[]): Promise<RolesRig> {
  const rig = await startRig({ name, seed: true });
  // TRAMP_DATABASE_URL is set (the suites skip only when it is not): a database that did not come up is a red, never a skip.
  if (rig.dbUrl === null) throw new Error(`TRAMP_DATABASE_URL is set but no scratch database came up:\n${rig.setupLog.join("\n")}`);
  const failed = rig.setupLog.filter((l) => /-> exit [1-9]/.test(l));
  if (failed.length > 0) throw new Error(`the scratch database setup failed:\n${failed.join("\n")}`);
  const tokens: Record<string, string> = {};
  for (const who of people) {
    const r = spawnSync("npm", ["run", "--silent", "session", "--", who], { cwd: SERVER_DIR, encoding: "utf8", env: { ...process.env, TRAMP_DATABASE_URL: rig.dbUrl ?? "" } });
    if (r.status !== 0) throw new Error(`session ${who}: exit ${r.status} ${r.stderr}`);
    tokens[who] = r.stdout.trim();
  }
  const call: RolesRig["call"] = (who, method, url, body) => rig.call(method, url, { token: tokens[who] ?? "", ...(body === undefined ? {} : { body }) });
  const ok: RolesRig["ok"] = async (who, method, url, body, status) => {
    const a = await call(who, method, url, body);
    expectStatus(a, status ?? 200, `${method} ${url} as ${who}`);
    return a.body as never;
  };
  const signInAs: RolesRig["signInAs"] = async (who, email) => {
    const s = await rig.signIn(email);
    tokens[who] = s.token;
    return s.personId;
  };
  const roleId: RolesRig["roleId"] = (roleName) => {
    const id = rig.sql(`SELECT r.id FROM role r JOIN person p ON p.organisation_id = r.organisation_id WHERE p.id = '${MARC}' AND r.name = '${roleName.replace(/'/g, "''")}'`)[0]?.[0];
    expect(id, `role ${roleName} in the database`).toMatch(/^rol_/);
    return id ?? "";
  };
  return { rig, tokens, call, ok, signInAs, roleId };
}

/** The refusal's code and message, for the assertions on its words. */
export function errorOf(a: Answer): { code: string | undefined; message: string } {
  const e = (a.body as { error?: { code?: string; message?: string } } | null)?.error;
  return { code: e?.code, message: e?.message ?? "" };
}
