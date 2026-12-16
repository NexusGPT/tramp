/**
 * server-wiring: the service main.ts starts, on a throwaway Postgres this file starts and stops itself (TLS on,
 * its own test authority) and a FAKE platform (a local HTTP server standing in for Nexus: no live bank, mailbox,
 * reader or sender is ever reached; the mail port only searches, never sends).
 * Cases: run.ts opens with TLS from the settings · schema.ts mirrors 0002 (verify.ts) · the one pool reaches the
 * core, the connection directory and the files store · the service boots without a database · the program entry.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { ibanChecksumOk } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSessionFor } from "../src/core/index.js";
import { startService, type Service } from "../src/main.js";
import { makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import { postgresAvailable, startLocalPostgres, type LocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER_DIR = fileURLToPath(new URL("../", import.meta.url));
const [IBAN_A, IBAN_B, IBAN_C, IBAN_D, IBAN_X] = ["BE10 0000 0000 0001", "BE20 0000 0000 0002", "BE30 0000 0000 0003", "BE40 0000 0000 0004", "BE50 0000 0000 0005"];
const compact = (iban: string) => iban.replace(/\s+/g, "");
/** The fake platform's MyBanx: which accounts each credential gives. */
const ACCOUNTS: Record<string, string[]> = { cred_bank_a: [IBAN_A], cred_bank_a2: [IBAN_A], cred_bank_b: [IBAN_B], cred_bank_c: [IBAN_C] };
const PLACEHOLDER_KEY = "test-placeholder-not-a-key";

async function freePort(): Promise<number> {
  const server = createNetServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

type Seen = { tool: string; action: string; credentialId: string | null };
async function startFakePlatform(): Promise<{ url: string; seen: Seen[]; close(): Promise<void> }> {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c: Buffer) => (raw += c.toString()));
    req.on("end", () => {
      const tool = /\/api\/public\/v1\/tools\/([^/]+)\/execute$/.exec(req.url ?? "")?.[1] ?? `unknown ${req.url}`;
      const body = JSON.parse(raw || "{}") as { action?: string; credentialId?: string };
      const credentialId = body.credentialId ?? null;
      seen.push({ tool, action: body.action ?? "?", credentialId });
      const result =
        body.action === "ListBankAccounts"
          ? (ACCOUNTS[credentialId ?? ""] ?? []).map((iban, i) => ({ id: `acc_${credentialId}_${i}`, account: compact(iban), currency: "EUR" }))
          : body.action === "GetLatestBalance"
            ? { amount: 12.5 }
            : body.action === "ListTransactions"
              ? []
              : { value: [] };
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ success: true, result }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, seen, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

/** Runs a script of server/ as its own process, without blocking this worker (a blocked worker misses vitest's calls). */
const tsx = (file: string, args: string[], env: Record<string, string>): Promise<{ code: number | null; text: string }> =>
  new Promise((resolve) => {
    const child = spawn("npx", ["tsx", file, ...args], { cwd: SERVER_DIR, env: { ...process.env, ...env } });
    let text = "";
    child.stdout.on("data", (c: Buffer) => (text += c.toString()));
    child.stderr.on("data", (c: Buffer) => (text += c.toString()));
    child.on("close", (code) => resolve({ code, text }));
  });

describe.skipIf(!postgresAvailable())("server-wiring on a throwaway Postgres with TLS and a fake platform", () => {
  let pg: LocalPostgres;
  let platform: Awaited<ReturnType<typeof startFakePlatform>>;
  let tls: Record<string, string>;

  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("wire");
    platform = await startFakePlatform();
    tls = { TRAMP_DATABASE_URL: pg.url("wire"), TRAMP_DATABASE_SSL: "verify", TRAMP_DATABASE_CA: pg.caPem };
  }, 120_000);
  afterAll(async () => {
    await platform?.close();
    pg?.stop();
  });

  it("WIRE-001 run.ts opens the database through databaseConfig: TLS and its authority come from the settings, never the URL", async () => {
    const wrongCa = await tsx("migrations/run.ts", [], { ...tls, TRAMP_DATABASE_CA: pg.wrongCaPem });
    expect([wrongCa.code, wrongCa.text]).toEqual([1, expect.stringMatching(/self[- ]signed|unable to verify|certificate/i)]);
    const urlSaysNoTls = await tsx("migrations/run.ts", [], { ...tls, TRAMP_DATABASE_URL: `${pg.url("wire")}?sslmode=disable`, TRAMP_DATABASE_CA: pg.wrongCaPem });
    expect(urlSaysNoTls.code, "the URL's sslmode=disable must not switch the checked TLS off").toBe(1);
    const up = await tsx("migrations/run.ts", [], tls);
    expect([up.code, up.text]).toEqual([0, expect.stringMatching(/database TLS: verify \(from the setting\)[\s\S]*applied 0002_service_records[\s\S]*applied 0003_v2_records[\s\S]*applied 0004_v1_extensions[\s\S]*tables: 0 before, 291 after/)]);
  }, 90_000);

  it("WIRE-002 schema.ts mirrors 0004: verify.ts exits 0 at 0004 and 1 once 0004 or 0002 is reversed (over TLS)", async () => {
    const wrongCa = await tsx("migrations/checks/verify.ts", [], { ...tls, TRAMP_DATABASE_CA: pg.wrongCaPem });
    expect([wrongCa.code, wrongCa.text], "verify.ts opens through databaseConfig too").toEqual([1, expect.stringMatching(/self[- ]signed|unable to verify|certificate/i)]);
    const at4 = await tsx("migrations/checks/verify.ts", [], tls);
    expect([at4.code, at4.text.trim().split("\n").at(-1)]).toEqual([0, expect.stringMatching(/^verify clean: 15 store tables and 3 service tables match the contract; 25 live tables match the 25 Drizzle tables/)]);
    expect((await tsx("migrations/run.ts", ["down"], tls)).text).toMatch(/reversed 0004_v1_extensions; tables: 291 before, 290 after/);
    const at3 = await tsx("migrations/checks/verify.ts", [], tls);
    expect([at3.code, at3.text], "the Drizzle mirror follows 0004, so verify.ts finds the version 1 tables without their 0004 columns").toEqual([1, expect.stringMatching(/DIFF Drizzle→live/)]);
    expect((await tsx("migrations/run.ts", ["down"], tls)).text).toMatch(/reversed 0003_v2_records; tables: 290 before, 24 after/);
    expect((await tsx("migrations/run.ts", ["down"], tls)).text).toMatch(/reversed 0002_service_records; tables: 24 before, 20 after/);
    const at1 = await tsx("migrations/checks/verify.ts", [], tls);
    expect([at1.code, at1.text]).toEqual([1, expect.stringMatching(/DIFF Drizzle→live: table device_registration \(device_registration\) is missing/)]);
    expect((await tsx("migrations/run.ts", [], tls)).text).toMatch(/applied 0002_service_records[\s\S]*applied 0003_v2_records[\s\S]*applied 0004_v1_extensions/);
  }, 150_000);

  describe("the service main.ts starts: one pool for the core, the connection directory and the files store", () => {
    let service: Service;
    let base: string;
    beforeAll(async () => {
      // its own database, so these cases never depend on the migration cases above having run
      pg.createDatabase("wire_service");
      const db = { ...tls, TRAMP_DATABASE_URL: pg.url("wire_service") };
      const migrated = await tsx("migrations/run.ts", [], db);
      expect([migrated.code, migrated.text]).toEqual([0, expect.stringMatching(/tables: 0 before, 291 after/)]);
      const port = await freePort();
      base = `http://127.0.0.1:${port}`;
      service = await startService(
        readEnv({
          ...db,
          PORT: String(port),
          TRAMP_TODAY: "2026-11-17",
          TRAMP_BANK_MODE: "nexus",
          TRAMP_MAIL_LIVE: "yes",
          NEXUS_API_KEY: PLACEHOLDER_KEY,
          NEXUS_BASE_URL: platform.url,
          NEXUS_MYBANX_TOOL_ID: "tool_mybanx01",
          TRAMP_FILES_MODE: "postgres",
          TRAMP_FILES_LINK_SECRET: "wire-test-link-secret-0123456789abcdef",
        }),
      );
      const conn = (id: string, entity: string, kind: string, provider: string, state: string, cred: string | null, iban: string | null) =>
        service.db!.pool.query(
          `INSERT INTO connection (id, entity_id, kind, provider, state, label, nexus_credential_id, bank_account_iban) VALUES ($1, $2, $3, $4, $5, 'wire', $6, $7)`,
          [id, entity, kind, provider, state, cred, iban],
        );
      await service.db!.pool.query(`INSERT INTO organisation (id, name, has_subsidiaries, created_at) VALUES ('org_wire000001', 'Wire', true, now())`);
      await service.db!.pool.query(
        `INSERT INTO entity (id, organisation_id, name, mailbox, created_at) VALUES ('ent_wirea00001', 'org_wire000001', 'A', 'a@wire-example.test', now()), ('ent_wireb00001', 'org_wire000001', 'B', 'b@wire-example.test', now())`,
      );
      await service.db!.pool.query(
        `INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES ('per_wire000001', 'org_wire000001', 'Lead', 'lead@wire-example.test', 'active', 'finance_lead', true, now())`,
      );
      await conn("con_wiremaila1", "ent_wirea00001", "mailbox", "outlook", "connected", "cred_mail_a", null);
      await conn("con_wirebanka1", "ent_wirea00001", "bank", "bnp_paribas_fortis", "connected", "cred_bank_a", IBAN_A);
      await conn("con_wirebankb1", "ent_wireb00001", "bank", "kbc", "ends_soon", "cred_bank_b", IBAN_B);
      await conn("con_wirebankc1", "ent_wireb00001", "bank", "ing", "expired", "cred_bank_c", IBAN_C);
      await conn("con_wirebankd1", "ent_wireb00001", "bank", "belfius", "connected", null, IBAN_D);
    }, 60_000);
    afterAll(async () => {
      await service?.stop();
    });

    it("WIRE-003 each bank and mailbox call names ITS connection's own credential (fake platform)", async () => {
      for (const iban of [IBAN_A, IBAN_B, IBAN_C, IBAN_D, IBAN_X]) expect(ibanChecksumOk(iban), `${iban} must not be a real account`).toBe(false);
      platform.seen.length = 0;
      expect(await service.ports.bank.listMovements({ iban: IBAN_A, since: "2026-10-01" })).toEqual([]);
      expect(await service.ports.bank.balance({ iban: IBAN_B })).toEqual({ cents: 1250, currency: "EUR" });
      await service.ports.mail.searchBySupplierDomain({ mailbox: "A@Wire-Example.test", domain: "garagenordique.test", since: "2026-10-01" });
      expect(platform.seen).toEqual([
        { tool: "tool_mybanx01", action: "ListBankAccounts", credentialId: "cred_bank_a" },
        { tool: "tool_mybanx01", action: "ListTransactions", credentialId: "cred_bank_a" },
        { tool: "tool_mybanx01", action: "ListBankAccounts", credentialId: "cred_bank_b" },
        { tool: "tool_mybanx01", action: "GetLatestBalance", credentialId: "cred_bank_b" },
        expect.objectContaining({ credentialId: "cred_mail_a" }),
      ]);
    });

    it("WIRE-004 an account or mailbox without a usable link refuses before any platform call, never borrowing another link's credential", async () => {
      platform.seen.length = 0;
      for (const iban of [IBAN_C, IBAN_D, IBAN_X]) {
        await expect(service.ports.bank.listMovements({ iban, since: "2026-10-01" }), iban).rejects.toMatchObject({ code: "upstream_down" });
      }
      const pay = { idempotencyKey: "po_wire000001", fromIban: IBAN_D, toIban: IBAN_X, beneficiary: "Garage", amount: { cents: 100, currency: "EUR" as const }, reference: "wire" };
      expect(await service.ports.bank.createPayment(pay)).toEqual({ kind: "refused", why: "this bank account is not connected on this copy" });
      await expect(service.ports.mail.searchBySupplierDomain({ mailbox: "b@wire-example.test", domain: "garagenordique.test", since: "2026-10-01" })).rejects.toMatchObject({ code: "upstream_down" });
      expect(platform.seen).toEqual([]);
    });

    it("WIRE-005 the directory reads the connection rows at each call: a renewed credential counts at once", async () => {
      await service.db!.pool.query(`UPDATE connection SET nexus_credential_id = 'cred_bank_a2' WHERE id = 'con_wirebanka1'`);
      platform.seen.length = 0;
      await service.ports.bank.listMovements({ iban: IBAN_A, since: "2026-10-01" });
      expect(platform.seen.map((s) => s.credentialId)).toEqual(["cred_bank_a2", "cred_bank_a2"]);
    });

    it("WIRE-006 the core checks sessions on the same database, and HTTP answers", async () => {
      expect((await fetch(`${base}/health`)).status).toBe(200);
      expect((await fetch(`${base}/v1/me`)).status).toBe(401);
      const opened = await openSessionFor(service.db!, makeClock(readEnv({ TRAMP_TODAY: "2026-11-17" })), { email: "lead@wire-example.test", name: "Lead" });
      const me = await fetch(`${base}/v1/me`, { headers: { authorization: `Bearer ${opened!.token}` } });
      expect([401, 500]).not.toContain(me.status);
    });

    it("WIRE-007 the files store in postgres mode uses the core's ONE pool: it stores in stored_file, and stops with the service", async () => {
      const bytes = new TextEncoder().encode("wire test file");
      await service.ports.files.put({ key: "wire/test.txt", bytes, contentType: "text/plain" });
      expect((await service.db!.pool.query(`SELECT size_bytes FROM stored_file WHERE key = 'wire/test.txt'`)).rows).toEqual([{ size_bytes: String(bytes.length) }]);
      expect(new TextDecoder().decode(await service.ports.files.get("wire/test.txt"))).toBe("wire test file");
      await service.stop();
      await expect(service.ports.files.get("wire/test.txt"), "a second pool would still answer").rejects.toMatchObject({ code: "upstream_down" });
    });
  });
});

describe("the service boots without a database", () => {
  const keyed = { TRAMP_BANK_MODE: "nexus", TRAMP_MAIL_LIVE: "yes", NEXUS_API_KEY: PLACEHOLDER_KEY, NEXUS_MYBANX_TOOL_ID: "tool_mybanx01" };

  it("WIRE-008 no TRAMP_DATABASE_URL: /health answers; the platform routes refuse without calling (no directory = no credential)", async () => {
    const platform = await startFakePlatform();
    const port = await freePort();
    const service = await startService(readEnv({ ...keyed, NEXUS_BASE_URL: platform.url, PORT: String(port) }));
    try {
      expect(service.db).toBeNull();
      expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
      await expect(service.ports.bank.listMovements({ iban: IBAN_A, since: "2026-10-01" })).rejects.toMatchObject({ code: "upstream_down" });
      await expect(service.ports.mail.searchBySupplierDomain({ mailbox: "a@wire-example.test", domain: "x-mail.test", since: "2026-10-01" })).rejects.toMatchObject({ code: "upstream_down" });
      expect(platform.seen).toEqual([]);
    } finally {
      await service.stop();
      await platform.close();
    }
  });

  it("WIRE-009 a database that does not answer: the service still boots; a call needing a link refuses with upstream_down", async () => {
    const platform = await startFakePlatform();
    const [port, deadPort] = [await freePort(), await freePort()];
    const service = await startService(readEnv({ ...keyed, NEXUS_BASE_URL: platform.url, PORT: String(port), TRAMP_DATABASE_URL: `postgres://nobody@127.0.0.1:${deadPort}/none` }));
    try {
      expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
      await expect(service.ports.bank.balance({ iban: IBAN_A })).rejects.toMatchObject({ code: "upstream_down", message: "the connection records could not be read" });
      expect(platform.seen).toEqual([]);
    } finally {
      await service.stop();
      await platform.close();
    }
  });

  it("WIRE-010 the program entry: `node --import tsx src/main.ts` serves /health and stops cleanly on SIGTERM", async () => {
    const port = await freePort();
    const child = spawn("node", ["--import", "tsx", "src/main.ts"], { cwd: SERVER_DIR, env: { ...process.env, PORT: String(port), TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: "" } });
    let output = "";
    child.stdout.on("data", (c: Buffer) => (output += c.toString()));
    child.stderr.on("data", (c: Buffer) => (output += c.toString()));
    const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
    try {
      let status = 0;
      for (let i = 0; i < 60 && status !== 200; i += 1) {
        status = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.status, () => 0);
        if (status !== 200) await new Promise((r) => setTimeout(r, 250));
      }
      expect(status, output).toBe(200);
    } finally {
      child.kill("SIGTERM");
    }
    expect(await exited, output).toBe(0);
  }, 30_000);
});
