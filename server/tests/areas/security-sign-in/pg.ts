import { execFileSync } from "node:child_process";
import { postgresAvailable } from "../../fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "../../fixtures/contract/local-postgres.js";

/**
 * The run script (_captures/svc-security-sign-in/run-tests.sh) starts ONE throwaway Postgres for both spec files and
 * hands its address here (SECSIGNIN_PG = postgres://tramp@127.0.0.1:<port>); each spec file makes its own database.
 * Without it, each file starts its own (tests/fixtures/contract/local-postgres.ts).
 */
export type Pg = Pick<LocalPostgres, "url" | "createDatabase" | "psqlFile" | "stop">;

export function externalPostgres(base: string): Pg {
  const u = new URL(base);
  const psql = (db: string, args: string[]) =>
    execFileSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-h", u.hostname, "-p", u.port, "-U", u.username, "-d", db, ...args], { stdio: ["ignore", "pipe", "pipe"] });
  return {
    url: (db: string) => `${base}/${db}`,
    createDatabase: (db: string) => void psql("postgres", ["-c", `DROP DATABASE IF EXISTS ${db}`, "-c", `CREATE DATABASE ${db}`]),
    psqlFile: (db: string, file: string) => void psql(db, ["-f", file]),
    stop: () => undefined,
  };
}

/**
 * Whether the sign-in database tests run, never a silent skip: SECSIGNIN_PG (one throwaway server for the run) or
 * the local Postgres binaries make them run. When TRAMP_DATABASE_URL is set (a machine meant to run database tests)
 * and neither is there, the suite FAILS with the reason instead of being reported as skipped. With none of the
 * three, it skips and says why.
 */
export function dbTestsRun(): boolean {
  if (process.env["SECSIGNIN_PG"]) return true;
  if (postgresAvailable()) return true;
  if (process.env["TRAMP_DATABASE_URL"]) {
    throw new Error("TRAMP_DATABASE_URL is set but initdb, pg_ctl, psql or openssl is missing and SECSIGNIN_PG is unset: the sign-in database tests cannot run");
  }
  console.warn("security-sign-in database tests skipped: no SECSIGNIN_PG, no TRAMP_DATABASE_URL, no local Postgres binaries");
  return false;
}
