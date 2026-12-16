/**
 * svc-security-sign-in: the database tests never skip silently on a machine meant to run them. With
 * TRAMP_DATABASE_URL set, no SECSIGNIN_PG and no Postgres binaries on PATH, the suite fails with the reason
 * (pg.ts dbTestsRun). Shown red by a mutation of the rule.
 */
import { afterEach, describe, expect, it } from "vitest";
import { dbTestsRun } from "./pg.js";

const saved = { PATH: process.env["PATH"], SECSIGNIN_PG: process.env["SECSIGNIN_PG"], TRAMP_DATABASE_URL: process.env["TRAMP_DATABASE_URL"] };
const put = (name: keyof typeof saved, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

describe("security sign-in: database tests never skip silently", () => {
  afterEach(() => {
    for (const name of ["PATH", "SECSIGNIN_PG", "TRAMP_DATABASE_URL"] as const) put(name, saved[name]);
  });

  it("with TRAMP_DATABASE_URL set and no way to reach a database, the suite fails with the reason", () => {
    put("PATH", "/nonexistent-for-this-test");
    put("SECSIGNIN_PG", undefined);
    put("TRAMP_DATABASE_URL", "postgres://tramp@127.0.0.1:1/none");
    expect(() => dbTestsRun()).toThrow(/TRAMP_DATABASE_URL is set/);
  });

  it("SECSIGNIN_PG alone makes them run, with no local binaries", () => {
    put("PATH", "/nonexistent-for-this-test");
    put("SECSIGNIN_PG", "postgres://tramp@127.0.0.1:1");
    expect(dbTestsRun()).toBe(true);
  });
});
