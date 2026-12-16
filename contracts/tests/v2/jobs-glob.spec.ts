import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

/**
 * SPEC SOURCE: lane contract-v2 Done-when 3: "server/src/jobs/index.ts loads server/src/areas/*\/jobs.ts by glob".
 * Each area lane owns its own jobs.ts (export const jobs: AreaJob[]); nobody edits a shared list.
 */
type Cadence = { kind: "daily" } | { kind: "every_minutes"; minutes: number };
type AreaJob = { name: string; area: string; cadence: Cadence; run(...a: unknown[]): Promise<unknown> };
type JobsModule = {
  loadAreaJobs(areasDir?: string): Promise<AreaJob[]>;
  dueAreaJobs(jobs: readonly AreaJob[], last: ReadonlyMap<string, string>, now: string, today: string): AreaJob[];
  AREAS_DIR: string;
};

const load = async () => (await import(new URL("../../../server/src/jobs/index.ts", import.meta.url).href)) as JobsModule;
const dir = mkdtempSync(join(tmpdir(), "tramp-areas-"));

function area(name: string, body: string | null): void {
  mkdirSync(join(dir, name), { recursive: true });
  if (body !== null) writeFileSync(join(dir, name, "jobs.ts"), body);
}

area("cash", `export const jobs = [{ name: "cash.forecast", cadence: { kind: "daily" }, run: async () => "ok" }];\n`);
area("notices", `export const jobs = [{ name: "notices.digest", cadence: { kind: "every_minutes", minutes: 60 }, run: async () => "ok" }];\n`);
area("sheets", null);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the area jobs are found by glob", () => {
  it("V2-JB-01 every <area>/jobs.ts is loaded, an area without one is skipped, and each job names its area", async () => {
    const { loadAreaJobs } = await load();
    const jobs = await loadAreaJobs(dir);
    expect(jobs.map((j) => `${j.area}:${j.name}`)).toEqual(["cash:cash.forecast", "notices:notices.digest"]);
  });

  it("V2-JB-02 a jobs.ts without the `jobs` list, or with a job of no cadence, is a loud error naming the file", async () => {
    const { loadAreaJobs } = await load();
    area("broken", `export const other = 1;\n`);
    await expect(loadAreaJobs(dir)).rejects.toThrow(/broken[\\/]jobs\.ts/);
    rmSync(join(dir, "broken"), { recursive: true, force: true });
    area("nocadence", `export const jobs = [{ name: "x.y", run: async () => 1 }];\n`);
    await expect(loadAreaJobs(dir)).rejects.toThrow(/nocadence[\\/]jobs\.ts/);
    rmSync(join(dir, "nocadence"), { recursive: true, force: true });
  });

  it("V2-JB-03 two jobs of one name are refused", async () => {
    const { loadAreaJobs } = await load();
    area("dupe", `export const jobs = [{ name: "cash.forecast", cadence: { kind: "daily" }, run: async () => 1 }];\n`);
    await expect(loadAreaJobs(dir)).rejects.toThrow(/cash\.forecast/);
    rmSync(join(dir, "dupe"), { recursive: true, force: true });
  });

  it("V2-JB-04 what is due is read on the service clock: a daily job once per day, an every-N job after N minutes", async () => {
    const { loadAreaJobs, dueAreaJobs } = await load();
    const jobs = await loadAreaJobs(dir);
    const none = new Map<string, string>();
    expect(dueAreaJobs(jobs, none, "2026-11-17T09:00:00+01:00", "2026-11-17").map((j) => j.name)).toEqual(["cash.forecast", "notices.digest"]);
    const last = new Map([["cash.forecast", "2026-11-17T08:00:00+01:00"], ["notices.digest", "2026-11-17T08:30:00+01:00"]]);
    expect(dueAreaJobs(jobs, last, "2026-11-17T09:00:00+01:00", "2026-11-17").map((j) => j.name)).toEqual([]);
    expect(dueAreaJobs(jobs, last, "2026-11-17T09:30:00+01:00", "2026-11-17").map((j) => j.name)).toEqual(["notices.digest"]);
    expect(dueAreaJobs(jobs, last, "2026-11-18T00:01:00+01:00", "2026-11-18").map((j) => j.name)).toEqual(["cash.forecast", "notices.digest"]);
  });

  it("V2-JB-05 the service reads server/src/areas by default", async () => {
    const { AREAS_DIR } = await load();
    expect(AREAS_DIR.replace(/\\/g, "/")).toMatch(/server\/src\/areas$/);
  });
});
