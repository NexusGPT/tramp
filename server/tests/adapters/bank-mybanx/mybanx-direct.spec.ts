import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createBankPort, createMybanxDirectBank } from "../../../src/adapters/bank/index.js";
import type { BankPort } from "../../../src/ports/index.js";
import { ApiFailure, readEnv } from "../../../src/ports/index.js";
import { ACCOUNT_ID, type FakeMybanx, IBAN, startFakeMybanx, transaction } from "./fake-mybanx.js";

let fake: FakeMybanx;
let logs: string[];
let bank: BankPort;

const make = (keysDir: string | undefined): BankPort =>
  createMybanxDirectBank({ keysDir, baseUrl: fake.baseUrl, log: (line) => logs.push(line), now: () => fake.clock.t });
const posts = (path: string): number => fake.hits.filter((h) => h.method === "POST" && h.path === path).length;
const gets = (path: string): number => fake.hits.filter((h) => h.method === "GET" && h.path === path).length;
const BALANCE = `/v2/bankaccounts/${ACCOUNT_ID}/balances`;
const MINUTE = 60 * 1000;

beforeEach(async () => {
  fake = await startFakeMybanx();
  logs = [];
  bank = make(fake.keysDir);
});
afterEach(async () => {
  await fake.close();
});

describe("direct MyBanx reads (TRAMP_BANK_MODE=mybanx)", () => {
  it("signs in with the two key files, then reads accounts, pages newest first and the balance", async () => {
    const page0 = Array.from({ length: 200 }, (_, i) => transaction(i + 1, "2026-12-10", -(i + 1)));
    const page1 = [transaction(201, "2026-12-02", 50), transaction(202, "2026-12-01", 60), transaction(203, "2026-11-20", 70)];
    fake.pages.set(0, page0);
    fake.pages.set(1, page1);
    fake.pages.set(2, [transaction(204, "2026-11-19", 80)]);

    const movements = await bank.listMovements({ iban: IBAN, since: "2026-12-01" });
    const money = await bank.balance({ iban: IBAN });

    const first = fake.hits[0];
    expect(first?.method).toBe("POST");
    expect(first?.path).toBe("/v2/auth");
    expect(first?.body).toMatchObject({ applicationKey: fake.applicationKey, clientKey: fake.clientKey });
    expect(fake.hits.slice(1).every((h) => h.method === "GET" && h.authorization?.startsWith("Bearer bearer-1-"))).toBe(true);
    expect(movements).toHaveLength(202);
    expect(movements[0]?.bankId).toBe("202"); // oldest first
    expect(movements[201]?.bankId).toBe("1");
    expect(movements[201]).toMatchObject({ direction: "out", amount: { cents: 100, currency: "EUR" }, bankAccountIban: "BE68 5390 0754 7035" });
    expect(gets(`/v2/bankaccounts/${ACCOUNT_ID}/transactions/pages/2?pageSize=200`)).toBe(0); // stopped at the older movement
    expect(money).toEqual({ cents: 173140, currency: "EUR" });
    expect(posts("/v2/auth")).toBe(1);
    expect(bank.describe().state).toBe("live");
  });
});

describe("the bearer", () => {
  it("is reused before its 2-hour expiry, then refreshed ONCE while a second concurrent call waits for the same refresh", async () => {
    await bank.balance({ iban: IBAN });
    fake.clock.t += 60 * MINUTE;
    await bank.balance({ iban: IBAN });
    expect(posts("/v2/auth/refresh")).toBe(0);

    fake.clock.t += 59 * MINUTE; // one minute before validUntil: inside the renewal margin
    let release: () => void = () => undefined;
    fake.holdRefresh = new Promise<void>((resolve) => {
      release = resolve;
    });
    const both = Promise.all([bank.balance({ iban: IBAN }), bank.balance({ iban: IBAN })]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    release();
    const answers = await both;

    expect(answers).toEqual([{ cents: 173140, currency: "EUR" }, { cents: 173140, currency: "EUR" }]);
    expect(posts("/v2/auth/refresh")).toBe(1);
    expect(posts("/v2/auth")).toBe(1);
    const lastTwo = fake.hits.filter((h) => h.path === BALANCE).slice(-2);
    expect(lastTwo.every((h) => h.authorization?.startsWith("Bearer bearer-2-"))).toBe(true);
  });

  it("a 401 on a read refreshes once and retries once; a second 401 is an access right and fails", async () => {
    await bank.balance({ iban: IBAN });
    fake.valid.clear(); // MyBanx no longer accepts the bearer
    expect(await bank.balance({ iban: IBAN })).toEqual({ cents: 173140, currency: "EUR" });
    expect(posts("/v2/auth/refresh")).toBe(1);
    expect(gets(BALANCE)).toBe(3);

    fake.override = (hit) => (hit.path === BALANCE ? { status: 401, text: "No read access to this bank account" } : null);
    await expect(bank.balance({ iban: IBAN })).rejects.toBeInstanceOf(ApiFailure);
    expect(gets(BALANCE)).toBe(5); // the call and ONE retry
    expect(posts("/v2/auth/refresh")).toBe(2);
    expect(bank.describe().note).toMatch(/^failed: balance: MyBanx status 401: .*No read access/);
  });

  it("never sends a used refresh token again, even when the refresh got no answer", async () => {
    await bank.balance({ iban: IBAN });
    fake.clock.t += 2 * 60 * MINUTE; // expired
    fake.override = (hit) => (hit.path === "/v2/auth/refresh" ? { status: 0, text: "" } : null);
    await expect(bank.balance({ iban: IBAN })).rejects.toBeInstanceOf(ApiFailure);
    fake.override = null;
    expect(await bank.balance({ iban: IBAN })).toEqual({ cents: 173140, currency: "EUR" });

    const sent = fake.hits.filter((h) => h.path === "/v2/auth/refresh").map((h) => String(h.body?.refreshToken));
    expect(sent).toHaveLength(1);
    expect(new Set(sent).size).toBe(sent.length);
    expect(posts("/v2/auth")).toBe(2); // signed in again instead
    expect(fake.reuseSeen).toBe(false);
  });
});

describe("safety", () => {
  it("no key or token text appears in a log line, an error or the health note", async () => {
    await bank.balance({ iban: IBAN });
    const bearer = fake.hits.find((h) => h.path === BALANCE)?.authorization?.replace("Bearer ", "") ?? "missing";
    fake.valid.clear();
    fake.override = (hit) =>
      hit.path.startsWith("/v2/auth") ? { status: 401, text: `Invalid credentials ${fake.applicationKey} ${fake.clientKey} ${bearer}` } : null;
    const error: unknown = await bank.balance({ iban: IBAN }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiFailure);
    const texts = [...logs, error instanceof Error ? error.message : String(error), bank.describe().note];
    expect(logs.some((line) => line.includes("Invalid credentials"))).toBe(true); // MyBanx's own message is kept
    for (const text of texts) {
      expect(text).not.toContain(fake.applicationKey);
      expect(text).not.toContain(fake.clientKey);
      expect(text).not.toContain(bearer);
    }
  });

  it("refuses every payment with a reason, and no POST other than the two sign-in calls ever reaches MyBanx", async () => {
    fake.pages.set(0, [transaction(1, "2026-12-10", -5)]);
    await bank.listMovements({ iban: IBAN, since: "2026-12-01" });
    const before = fake.hits.length;
    const answer = await bank.createPayment({
      idempotencyKey: "po_123",
      fromIban: IBAN,
      toIban: "BE71096123456760",
      beneficiary: "Supplier",
      amount: { cents: 1000, currency: "EUR" },
      reference: "invoice 1",
    });

    expect(answer).toEqual({ kind: "refused", why: expect.stringContaining("read only") });
    expect(fake.hits.length).toBe(before);
    expect(fake.hits.filter((h) => h.method !== "GET").every((h) => h.path === "/v2/auth" || h.path === "/v2/auth/refresh")).toBe(true);
  });

  it("a missing keys folder or key file makes describe() missing, naming what is missing, and calls nothing", async () => {
    const partial = mkdtempSync(join(tmpdir(), "tramp-mybanx-partial-"));
    writeFileSync(join(partial, "mybanx-app.key"), "00000000-0000-4000-8000-000000000001\n");

    expect(make(undefined).describe()).toEqual({ state: "missing", note: "TRAMP_MYBANX_KEYS_DIR is not set" });
    expect(make(join(partial, "nowhere")).describe()).toMatchObject({ state: "missing", note: expect.stringContaining("does not exist") });
    const half = make(partial);
    expect(half.describe()).toMatchObject({ state: "missing", note: expect.stringContaining("mybanx-client.key") });
    expect(half.describe().note).not.toContain("00000000-0000-4000-8000-000000000001");
    await expect(half.balance({ iban: IBAN })).rejects.toBeInstanceOf(ApiFailure);
    expect(fake.hits).toHaveLength(0);

    const fromEnv = createBankPort(readEnv({ TRAMP_BANK_MODE: "mybanx" }));
    expect(fromEnv.describe()).toEqual({ state: "missing", note: "TRAMP_MYBANX_KEYS_DIR is not set" });
  });
});
