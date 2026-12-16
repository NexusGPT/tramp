import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Movement, ibanChecksumOk } from "@tramp/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  FAKE_AURORE_IBAN,
  FAKE_BALANCES,
  FAKE_FEED,
  createBankPort,
  createFakeBank,
  createNexusBank,
  isFakeBank,
} from "../src/adapters/bank/index.js";
import { brusselsDateTime } from "../src/adapters/bank/mybanx.js";
import { unwrapExecute } from "../src/adapters/bank/nexus-client.js";
import { ApiFailure, readEnv } from "../src/ports/index.js";
import type { BankMovement } from "../src/ports/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const bankDir = join(here, "../src/adapters/bank");
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(bankDir, "fixtures", name), "utf8"));

/** The movement as tramp stores it, minus what tramp adds (its id, the entity). */
const BankMovementSchema = Movement.omit({ id: true, entityId: true });

// ---------------------------------------------------------------- a local stand-in for the Nexus platform
interface Seen {
  method: string;
  path: string;
  apiKey: string | undefined;
  body: { action?: string; input?: Record<string, unknown> } | null;
}
type Reply = { status: number; body: unknown } | { status: number; raw: string };
let answer: (seen: Seen) => Reply = () => ({ status: 500, raw: "no handler" });
const seen: Seen[] = [];
let server: Server;
let baseUrl = "";
const API_KEY = "nxs_test_not_a_real_key";
const TOOL = "11111111-1111-4111-8111-111111111111";

const ok = (payload: unknown): Reply => ({ status: 200, body: { success: true, data: { success: true, toolId: TOOL, action: "x", result: payload } } });

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let text = "";
    req.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
    req.on("end", () => {
      const record: Seen = {
        method: req.method ?? "",
        path: req.url ?? "",
        apiKey: typeof req.headers["api-key"] === "string" ? req.headers["api-key"] : undefined,
        body: text === "" ? null : (JSON.parse(text) as Seen["body"]),
      };
      seen.push(record);
      const reply = answer(record);
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end("raw" in reply ? reply.raw : JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  seen.length = 0;
});

/** MyBanx through the stand-in: the recorded fixtures answer each operationId. */
function mybanxAnswers(overrides: Partial<Record<string, (s: Seen) => Reply>> = {}): (s: Seen) => Reply {
  return (s) => {
    const action = s.body?.action ?? "";
    const custom = overrides[action];
    if (custom !== undefined) return custom(s);
    if (action === "ListBankAccounts") return ok(fixture("mybanx-bankaccounts.json"));
    if (action === "ListTransactions") return s.body?.input?.pageId === 0 ? ok(fixture("mybanx-transactions-page0.json")) : ok(null);
    if (action === "GetLatestBalance") return ok(fixture("mybanx-balance.json"));
    if (action === "CreatePayment") return ok(fixture("mybanx-payment-response.json"));
    if (action === "GetPilotMessage") return ok("");
    return { status: 404, body: { success: false, error: { code: "NOT_FOUND", message: `Action not found: ${action}` } } };
  };
}

function nexusBank(extra: { senderEmail?: string; redirectUrl?: string; toolId?: string | null } = {}) {
  const lines: string[] = [];
  const bank = createNexusBank({
    client: { baseUrl, apiKey: API_KEY, timeoutMs: 5_000 },
    ...(extra.toolId === null ? {} : { toolId: extra.toolId ?? TOOL }),
    ...(extra.senderEmail === undefined ? {} : { senderEmail: extra.senderEmail }),
    ...(extra.redirectUrl === undefined ? {} : { redirectUrl: extra.redirectUrl }),
    log: (line) => lines.push(line),
  });
  return { bank, lines };
}

const executes = () => seen.filter((s) => s.path === `/api/public/v1/tools/${TOOL}/execute`);

// ---------------------------------------------------------------- the fake bank
describe("adapter-bank · the fake bank", () => {
  it("BANK-001 the default copy is the fake and returns the demo record's movements for Centre Aurore", async () => {
    const port = createBankPort(readEnv({}));
    expect(port.describe().state).toBe("fake");
    const movements = await port.listMovements({ iban: FAKE_AURORE_IBAN, since: "2026-10-01" });
    expect(movements).toHaveLength(FAKE_FEED.length);
    for (const m of movements) expect(BankMovementSchema.safeParse(m).success).toBe(true);
    const garage = movements.find((m) => m.counterparty === "Garage Nordique");
    expect(garage).toMatchObject({ date: "2026-10-17", amount: { cents: 173140, currency: "EUR" }, direction: "out", reference: "GN-0937" });
    const lumiere = movements.filter((m) => m.counterparty === "Lumiere Print BV");
    expect(lumiere.map((m) => [m.date, m.time, m.amount.cents])).toEqual([
      ["2026-11-10", "09:14", 188101],
      ["2026-11-12", "16:40", 188101],
    ]);
  });

  it("BANK-002 reads one account from a date: 'since' is inclusive, another account gets nothing, spacing does not matter", async () => {
    const bank = createFakeBank();
    const fromNov = await bank.listMovements({ iban: "be12345678902204", since: "2026-11-12" });
    expect(fromNov.map((m) => m.date)).toEqual(["2026-11-12", "2026-11-21", "2026-11-24", "2026-11-25", "2026-11-26"]);
    expect(await bank.listMovements({ iban: "BE62 5100 0754 7060", since: "2026-01-01" })).toEqual([]);
  });

  it("BANK-003 every IBAN of the fake's book fails the mod-97 check (none can be a real account)", () => {
    const ibans = new Set<string>([...Object.keys(FAKE_BALANCES), ...FAKE_FEED.flatMap((m) => [m.bankAccountIban, m.counterpartyIban ?? FAKE_AURORE_IBAN])]);
    expect(ibans.size).toBeGreaterThan(5);
    for (const iban of ibans) expect({ iban, real: ibanChecksumOk(iban) }).toEqual({ iban, real: false });
  });

  it("BANK-004 records each payment request once: a retry with the same key replays the first answer", async () => {
    const port = createBankPort(readEnv({ TRAMP_BANK_MODE: "fake" }));
    if (!isFakeBank(port)) throw new Error("the default bank port is not the fake");
    const request = {
      idempotencyKey: "po_eb5521000",
      fromIban: FAKE_AURORE_IBAN,
      toIban: "BE62 5100 0754 7060",
      beneficiary: "Elec Benelux Energie NV",
      amount: { cents: 109218, currency: "EUR" as const },
      reference: "+++090/1122/33417+++",
    };
    const first = await port.createPayment(request);
    const again = await port.createPayment(request);
    expect(first.kind).toBe("bank_link");
    expect(again).toEqual(first);
    expect(port.paymentRequests()).toHaveLength(1);
    expect(port.paymentRequests()[0]).toMatchObject({ idempotencyKey: "po_eb5521000", amount: { cents: 109218 }, answer: first });

    port.refusePaymentsWith("no payment right");
    expect(await port.createPayment({ ...request, idempotencyKey: "po_second0001" })).toEqual({ kind: "refused", why: "no payment right" });
    expect(port.paymentRequests()).toHaveLength(2);
  });

  it("BANK-005 balance: Aurore's account matches the Pay example (balance after = €18,407.55); an unknown account is null", async () => {
    const bank = createFakeBank();
    const balance = await bank.balance({ iban: FAKE_AURORE_IBAN });
    expect(balance).toEqual({ cents: 1949973, currency: "EUR" });
    expect((balance?.cents ?? 0) - 109218).toBe(1840755);
    expect(await bank.balance({ iban: "BE09 0000 0000 5530" })).toBeNull();
  });

  it("BANK-006 a test or the seed adds movements; a repeated (account, bank id) is the same movement", async () => {
    const bank = createFakeBank({ feed: [] });
    const extra: BankMovement = { ...(FAKE_FEED[0] as BankMovement), bankId: "T-1", date: "2026-12-01" };
    bank.add([extra, extra]);
    expect(await bank.listMovements({ iban: FAKE_AURORE_IBAN, since: "2026-01-01" })).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- the Nexus route to MyBanx
describe("adapter-bank · the Nexus route to MyBanx (local stand-in for the platform)", () => {
  it("BANK-010 maps the recorded MyBanx transactions page to the movement schema", async () => {
    answer = mybanxAnswers();
    const { bank, lines } = nexusBank();
    const movements = await bank.listMovements({ iban: "BE12 3456 7890 2204", since: "2026-11-01" });

    for (const m of movements) expect(BankMovementSchema.parse(m)).toEqual(m);
    expect(movements.map((m) => m.bankId)).toEqual(["1000098", "1000096", "1000095", "1000094"]); // oldest first; USD and October left out
    const byId = new Map(movements.map((m) => [m.bankId, m]));
    expect(byId.get("1000094")).toEqual({
      bankId: "1000094",
      bankAccountIban: "BE12 3456 7890 2204",
      date: "2026-11-26",
      time: null,
      direction: "out",
      amount: { cents: 109218, currency: "EUR" },
      counterparty: "Elec Benelux Energie NV",
      counterpartyIban: "BE62 5100 0754 7060",
      reference: "+++090/1122/33417+++",
    });
    expect(byId.get("1000095")).toMatchObject({ direction: "in", amount: { cents: 250000 }, reference: "Avance trésorerie novembre" });
    expect(byId.get("1000096")).toMatchObject({ counterparty: "Frais de tenue de compte", counterpartyIban: null, reference: null, amount: { cents: 3850 } });
    expect(byId.get("1000098")).toMatchObject({ date: "2026-11-12", time: "16:40", reference: "LP-4471", amount: { cents: 188101 } });
    expect(lines.some((l) => l.includes("1000097") && l.includes("USD"))).toBe(true);

    const calls = executes();
    expect(calls.map((c) => c.body?.action)).toEqual(["ListBankAccounts", "ListTransactions"]);
    expect(calls[1]?.body?.input).toEqual({ bankAccountId: "0b7c0d8e-0000-4000-8000-00000000a204", pageId: 0, pageSize: 200 });
    expect(calls.every((c) => c.method === "POST" && c.apiKey === API_KEY)).toBe(true);
  });

  it("BANK-011 reads page after page while pages are full, and stops at MyBanx's empty answer (204)", async () => {
    const tx = (fixture("mybanx-transactions-page0.json") as Array<Record<string, unknown>>)[0] ?? {};
    const fullPage = Array.from({ length: 200 }, (_, i) => ({ ...tx, sequence: 2000000 + i }));
    answer = mybanxAnswers({
      ListTransactions: (s) => (s.body?.input?.pageId === 0 ? ok(fullPage) : { status: 200, body: { success: true, data: { status: "success", output: "The action completed but returned no data" } } }),
    });
    const { bank } = nexusBank();
    const movements = await bank.listMovements({ iban: "BE12345678902204", since: "2026-01-01" });
    expect(movements).toHaveLength(200);
    expect(executes().filter((c) => c.body?.action === "ListTransactions").map((c) => c.body?.input?.pageId)).toEqual([0, 1]);
  });

  it("BANK-012 a platform failure is upstream_down and the log line carries the REAL body, never the key", async () => {
    answer = mybanxAnswers({ ListTransactions: () => ({ status: 502, body: { success: false, error: { code: "UPSTREAM", message: "MyBanx timeout after 30s on ListTransactions" } } }) });
    const { bank, lines } = nexusBank();
    const failure = await bank.listMovements({ iban: FAKE_AURORE_IBAN, since: "2026-11-01" }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ApiFailure);
    expect((failure as ApiFailure).code).toBe("upstream_down");
    expect(lines.join("\n")).toContain("MyBanx timeout after 30s on ListTransactions");
    expect(lines.join("\n")).not.toContain(API_KEY);
    expect(bank.describe().note).toContain("failed");
  });

  it("BANK-013 a page that breaks MyBanx's shape is refused at the boundary, not cast", async () => {
    answer = mybanxAnswers({ ListTransactions: () => ok([{ sequence: "not-a-number", amount: 1 }]) });
    const { bank, lines } = nexusBank();
    await expect(bank.listMovements({ iban: FAKE_AURORE_IBAN, since: "2026-11-01" })).rejects.toMatchObject({ code: "upstream_down" });
    expect(lines.join("\n")).toContain("breaks MyBanx's shape");
  });

  it("BANK-014 an account MyBanx does not hold is named in the log and refused", async () => {
    answer = mybanxAnswers();
    const { bank, lines } = nexusBank();
    await expect(bank.listMovements({ iban: "BE09 0000 0000 5530", since: "2026-11-01" })).rejects.toMatchObject({ code: "upstream_down" });
    expect(lines.join("\n")).toContain("no bank account BE09 0000 0000 5530");
  });

  it("BANK-015 single payment: the CreatePayment call carries MyBanx's required fields and the idempotency key", async () => {
    answer = mybanxAnswers();
    const { bank } = nexusBank({ senderEmail: "approver@example.test", redirectUrl: "https://tramp.example.test/payments/done" });
    const result = await bank.createPayment({
      idempotencyKey: "po_eb5521000",
      fromIban: FAKE_AURORE_IBAN,
      toIban: "BE62 5100 0754 7060",
      beneficiary: "Elec Benelux Energie NV",
      amount: { cents: 109218, currency: "EUR" },
      reference: "+++090/1122/33417+++",
    });
    expect(result).toEqual({ kind: "bank_link", url: "https://bank.example/approve/0b7c0d8e", bankPaymentId: "0b7c0d8e-0000-4000-8000-0000000fa101" });
    const call = executes().find((c) => c.body?.action === "CreatePayment");
    expect(call?.body?.input).toEqual({
      bankAccountId: "0b7c0d8e-0000-4000-8000-00000000a204",
      "Idempotency-Key": "po_eb5521000",
      redirectURL: "https://tramp.example.test/payments/done",
      senderEmail: "approver@example.test",
      counterpartyIBAN: "BE62510007547060",
      counterpartName: "Elec Benelux Energie NV",
      amount: 1092.18,
      currency: "EUR",
      end2EndId: "po_eb5521000",
      isInstant: false,
      dynamicFields: { trampPaymentOrderId: "po_eb5521000" },
      remittanceStructuredRef: "+++090/1122/33417+++",
    });
  });

  it("BANK-016 a payment the bank refuses (401: no payment right) is 'refused' with the details to copy; no sender set = refused with no call", async () => {
    answer = mybanxAnswers({ CreatePayment: () => ok("Pipedream action failed: 401 Unauthorized: senderEmail is not a user of the company") });
    const payment = { idempotencyKey: "po_x00001", fromIban: FAKE_AURORE_IBAN, toIban: "BE62 5100 0754 7060", beneficiary: "Elec", amount: { cents: 100, currency: "EUR" as const }, reference: "Invoice 1" };
    const withSender = nexusBank({ senderEmail: "approver@example.test", redirectUrl: "https://tramp.example.test/payments/done" });
    expect(await withSender.bank.createPayment(payment)).toEqual({ kind: "refused", why: "the bank refused the payment (401)" });
    expect(withSender.lines.join("\n")).toContain("senderEmail is not a user");

    seen.length = 0;
    const without = nexusBank();
    expect((await without.bank.createPayment(payment)).kind).toBe("refused");
    expect(executes()).toHaveLength(0);
  });

  it("BANK-017 balance and pilot messages through the platform", async () => {
    answer = mybanxAnswers();
    const { bank } = nexusBank();
    expect(await bank.balance({ iban: FAKE_AURORE_IBAN })).toEqual({ cents: 1840755, currency: "EUR" });
    expect(await bank.readPilotMessage()).toBeNull();
    answer = mybanxAnswers({ GetPilotMessage: () => ok("new-transactions:BE12345678902204") });
    expect(await bank.readPilotMessage()).toBe("new-transactions:BE12345678902204");
  });

  it("BANK-018 with no tool id the MyBanx tool is found once by name among the org's tools", async () => {
    answer = (s) => (s.path.startsWith("/api/public/v1/external-tools") ? { status: 200, body: { success: true, data: [{ id: TOOL, name: "MyBanx (tramp)" }, { id: "other", name: "Weather" }] } } : mybanxAnswers()(s));
    const { bank } = nexusBank({ toolId: null });
    await bank.balance({ iban: FAKE_AURORE_IBAN });
    await bank.balance({ iban: FAKE_AURORE_IBAN });
    expect(seen.filter((s) => s.path.startsWith("/api/public/v1/external-tools?search=mybanx"))).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- settings, keys, boot
describe("adapter-bank · settings and keys", () => {
  it("BANK-020 nexus mode builds without calling anything (boot resilience); without a Nexus key it is 'missing'", async () => {
    answer = mybanxAnswers();
    const live = createBankPort(readEnv({ TRAMP_BANK_MODE: "nexus", NEXUS_API_KEY: API_KEY, NEXUS_BASE_URL: baseUrl }));
    expect(live.describe().state).toBe("live");
    expect(seen).toHaveLength(0);

    const missing = createBankPort(readEnv({ TRAMP_BANK_MODE: "nexus" }));
    expect(missing.describe().state).toBe("missing");
    await expect(missing.listMovements({ iban: FAKE_AURORE_IBAN, since: "2026-11-01" })).rejects.toMatchObject({ code: "upstream_down" });
    expect((await missing.createPayment({ idempotencyKey: "po_x00002", fromIban: FAKE_AURORE_IBAN, toIban: "BE62 5100 0754 7060", beneficiary: "x", amount: { cents: 1, currency: "EUR" }, reference: "r" })).kind).toBe("refused");
  });

  it("BANK-021 no file of the bank adapter reads process.env: every key comes from the parsed server settings", () => {
    const files = readdirSync(bankDir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const file of files) expect({ file, readsEnv: readFileSync(join(bankDir, file), "utf8").includes("process.env") }).toEqual({ file, readsEnv: false });
  });

  it("BANK-022 the recorded fixtures carry exactly MyBanx's declared fields, and no IBAN in them can be real", () => {
    // required + declared properties copied from evidence/mybanx/swagger-v2.json, myBanks.API.DTO.Transaction
    const required = ["amount", "balanceAfter", "balanceBefore", "bankAccountId", "companyId", "dateCreated", "id", "isAnnotated", "sequence", "statementNumber"];
    const declared = new Set([...required, "executionId", "remoteId", "counterpartReference", "counterpartName", "currency", "domain", "family", "subFamily", "description", "remittanceStructuredRef", "remittanceStructuredCode", "remittanceStructuredIssuer", "remittanceUnstructured", "dateExecution", "dateValue", "end2EndId"]);
    const page = fixture("mybanx-transactions-page0.json") as Array<Record<string, unknown>>;
    for (const tx of page) {
      for (const key of required) expect(tx).toHaveProperty(key);
      for (const key of Object.keys(tx)) expect(declared.has(key)).toBe(true);
    }
    const ibans = page.map((tx) => tx.counterpartReference).filter((v): v is string => typeof v === "string" && /^[A-Z]{2}\d{2}/.test(v));
    const accounts = (fixture("mybanx-bankaccounts.json") as Array<{ account: string }>).map((a) => a.account);
    for (const iban of [...ibans, ...accounts]) expect({ iban, real: ibanChecksumOk(iban) }).toEqual({ iban, real: false });
  });
});

// ---------------------------------------------------------------- the platform's answer and dates
describe("adapter-bank · reading the platform's answer", () => {
  it("BANK-030 every documented answer shape reaches MyBanx's payload or its failure", () => {
    expect(unwrapExecute({ success: true, data: { success: true, result: [1] } })).toEqual({ ok: true, value: [1] });
    expect(unwrapExecute({ status: "success", output: { id: "a" }, executionTimeMs: 342 })).toEqual({ ok: true, value: { id: "a" } });
    expect(unwrapExecute({ success: true, data: { success: true, result: '[{"id":"b"}]' } })).toEqual({ ok: true, value: [{ id: "b" }] });
    expect(unwrapExecute({ status: "success", output: "The action completed but returned no data" })).toEqual({ ok: true, value: null });
    expect(unwrapExecute({ status: "error", error: "Request failed with status 503", output: null })).toMatchObject({ ok: false, error: { kind: "upstream", status: 503 } });
    expect(unwrapExecute({ success: true, data: { success: false, error: { message: "401 Unauthorized" } } })).toMatchObject({ ok: false, error: { status: 401 } });
    expect(unwrapExecute({ success: true, data: { result: { os: [{ k: "error", errorMessage: "rate limit 503" }] } } })).toMatchObject({ ok: false, error: { kind: "upstream", status: 503 } });
    expect(unwrapExecute({ success: true, data: { result: "Pipedream action returned an error: boom" } })).toMatchObject({ ok: false });
  });

  it("BANK-031 bank dates read in Brussels: a bare date keeps its day, an instant becomes Brussels time", () => {
    expect(brusselsDateTime("2026-10-17T00:00:00")).toEqual({ date: "2026-10-17", time: null });
    expect(brusselsDateTime("2026-10-17T00:00:00Z")).toEqual({ date: "2026-10-17", time: null });
    expect(brusselsDateTime("2026-11-12T15:40:00Z")).toEqual({ date: "2026-11-12", time: "16:40" });
    expect(brusselsDateTime("2026-11-30T23:30:00Z")).toEqual({ date: "2026-12-01", time: "00:30" });
    expect(brusselsDateTime("2026-07-01T09:05:00+02:00")).toEqual({ date: "2026-07-01", time: "09:05" });
    expect(brusselsDateTime("17/10/2026")).toBeNull();
  });
});
