import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readEnv } from "../src/ports/env.js";
import { DATABASE_PRESETS, FILE_PRESETS, databaseConfig } from "../src/ports/index.js";
import { postgresAvailable, startLocalPostgres, type LocalPostgres } from "./fixtures/contract/local-postgres.js";

/** Hosting (docs/CONTRACT-DELTAS.md 18 to 20): any Postgres, TLS by the settings, migration 0002, the presets document. */
const SERVER_DIR = fileURLToPath(new URL("../", import.meta.url));

describe("the database: any Postgres, TLS decided by the settings (delta 20)", () => {
  const cfg = (s: Record<string, string>) => databaseConfig(readEnv(s));

  it("CT-075 each database preset gives the TLS it promises; the URL's ssl words never reach node-postgres", () => {
    const neon = cfg({ TRAMP_DATABASE_URL: "postgres://u:p@ep-x.eu-central-1.aws.neon.tech/db?sslmode=require&channel_binding=require", TRAMP_DATABASE_SSL: "verify" });
    expect([neon?.sslMode, neon?.sslFrom, neon?.ssl]).toEqual(["verify", "setting", { rejectUnauthorized: true }]);
    expect(neon?.connectionString).not.toMatch(/sslmode/);
    const supabase = cfg({ TRAMP_DATABASE_URL: "postgres://postgres.abc:p@aws-0-eu-central-1.pooler.supabase.com:5432/postgres", TRAMP_DATABASE_SSL: "verify", TRAMP_DATABASE_CA: "PEM" });
    expect(supabase?.ssl).toEqual({ rejectUnauthorized: true, ca: "PEM" });
    expect(cfg({ TRAMP_DATABASE_URL: "postgres://u@localhost/tramp" })?.sslMode).toBe("off");
    expect(cfg({ TRAMP_DATABASE_URL: "postgres://u@db.example.be/tramp" })?.sslMode).toBe("verify");
    expect(cfg({ TRAMP_DATABASE_URL: "postgres://u@db.example.be/tramp?sslmode=require" })).toMatchObject({ sslMode: "require", sslFrom: "url", ssl: { rejectUnauthorized: false } });
    expect(cfg({ TRAMP_DATABASE_URL: "postgres://u@db.example.be/tramp?sslmode=disable" })?.ssl).toBe(false);
    expect(cfg({})).toBeNull();
    expect(() => cfg({ TRAMP_DATABASE_URL: "mysql://u@db/x" })).toThrow(/postgres:\/\//);
    for (const preset of DATABASE_PRESETS) expect(Object.keys(preset.settings)).toContain("TRAMP_DATABASE_URL");
  });

  describe.runIf(postgresAvailable())("against a local Postgres stand-in (TLS on, its own test authority)", () => {
    let pgLocal: LocalPostgres;
    beforeAll(async () => {
      pgLocal = await startLocalPostgres();
      pgLocal.createDatabase("tramp_presets");
    }, 60_000);
    afterAll(() => pgLocal?.stop());

    async function tlsOf(settings: Record<string, string>): Promise<boolean> {
      const config = databaseConfig(readEnv(settings));
      if (config === null) throw new Error("no database config");
      const client = new pg.Client({ connectionString: config.connectionString, ssl: config.ssl });
      await client.connect();
      try {
        const { rows } = await client.query("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()");
        return rows[0]?.ssl === true;
      } finally {
        await client.end();
      }
    }

    it("CT-076 self-hosted preset, same machine (off): connects without TLS", async () => {
      expect(await tlsOf({ TRAMP_DATABASE_URL: pgLocal.url("tramp_presets"), TRAMP_DATABASE_SSL: "off" })).toBe(false);
    });

    it("CT-077 Neon / self-hosted-elsewhere preset (verify): TLS with the certificate checked; a wrong authority is refused", async () => {
      expect(await tlsOf({ TRAMP_DATABASE_URL: pgLocal.url("tramp_presets"), TRAMP_DATABASE_SSL: "verify", TRAMP_DATABASE_CA: pgLocal.caPem })).toBe(true);
      await expect(tlsOf({ TRAMP_DATABASE_URL: pgLocal.url("tramp_presets"), TRAMP_DATABASE_SSL: "verify", TRAMP_DATABASE_CA: pgLocal.wrongCaPem })).rejects.toThrow(/self[- ]signed|unable to verify|certificate/i);
    });

    it("CT-078 Supabase preset without its CA (require): TLS on, certificate not checked", async () => {
      expect(await tlsOf({ TRAMP_DATABASE_URL: `${pgLocal.url("tramp_presets")}?sslmode=require` })).toBe(true);
    });

    it("CT-079 migrations 0002, 0003 and 0004 apply on top of 0001, reverse in order, and apply again (runner, local stand-in)", () => {
      pgLocal.createDatabase("tramp_mig");
      const run = (...args: string[]) =>
        execFileSync("npx", ["tsx", "migrations/run.ts", ...args], { cwd: SERVER_DIR, env: { ...process.env, TRAMP_DATABASE_URL: pgLocal.url("tramp_mig") }, encoding: "utf8" });
      expect(run()).toMatch(/applied 0002_service_records[\s\S]*applied 0003_v2_records[\s\S]*applied 0004_v1_extensions[\s\S]*tables: 0 before, 291 after/);
      expect(run("down")).toMatch(/reversed 0004_v1_extensions; tables: 291 before, 290 after/);
      expect(run("down")).toMatch(/reversed 0003_v2_records; tables: 290 before, 24 after/);
      expect(run("down")).toMatch(/reversed 0002_service_records; tables: 24 before, 20 after/);
      expect(run()).toMatch(/applied 0002_service_records[\s\S]*applied 0003_v2_records[\s\S]*applied 0004_v1_extensions[\s\S]*tables: 20 before, 291 after/);
    }, 90_000);
  });
});

describe("the hosting document", () => {
  it("CT-087 docs/HOSTING.md names every preset the code holds", () => {
    const text = readFileSync(fileURLToPath(new URL("../../docs/HOSTING.md", import.meta.url)), "utf8");
    for (const preset of [...DATABASE_PRESETS, ...FILE_PRESETS]) expect(text, preset.id).toContain(`\`${preset.id}\``);
  });
});
