import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A local stand-in for https://api.mybanx.io, answering in swagger-v2.json's shapes with invented values.
 * Its keys are random per run and written to a temporary folder: no real key exists in any test file.
 */
export interface Hit {
  method: string;
  path: string;
  authorization: string | undefined;
  body: Record<string, unknown> | null;
}

export const ACCOUNT_ID = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";
/** Invented: both IBANs FAIL the mod-97 check on purpose (docs/DIGEST.md trap 2), so neither can be a real account. */
export const IBAN = "BE68539007547035";
const TWO_HOURS = 2 * 60 * 60 * 1000;

export interface FakeMybanx {
  baseUrl: string;
  hits: Hit[];
  keysDir: string;
  applicationKey: string;
  clientKey: string;
  /** The fake clock shared with the adapter (ms since 1970). */
  clock: { t: number };
  /** Bearers MyBanx accepts right now; delete one to make it answer 401. */
  valid: Set<string>;
  /** Refresh tokens already used: a second use answers 401 and revokes all (doc-authentication.md "Reuse detection"). */
  usedRefresh: string[];
  reuseSeen: boolean;
  /** Transactions per page index (newest first); absent page → 204. */
  pages: Map<number, unknown[]>;
  balance: { status: number; body?: unknown };
  /** Overrides the answer of one path for the next calls; return null to fall through, status 0 to drop the connection. */
  override: ((hit: Hit) => { status: number; text: string } | null) | null;
  /** Holds every refresh answer until released, so concurrent calls overlap. */
  holdRefresh: Promise<void> | null;
  close(): Promise<void>;
}

export function transaction(sequence: number, date: string, amount: number): Record<string, unknown> {
  return {
    id: randomUUID(),
    sequence,
    amount,
    balanceBefore: 1000,
    balanceAfter: 1000 + amount,
    currency: "EUR",
    counterpartReference: "BE71096123456760",
    counterpartName: `Supplier ${sequence}`,
    description: null,
    remittanceStructuredRef: null,
    remittanceUnstructured: `invoice ${sequence}`,
    dateCreated: `${date}T00:00:00`,
    dateExecution: `${date}T00:00:00`,
    dateValue: `${date}T00:00:00`,
  };
}

export async function startFakeMybanx(): Promise<FakeMybanx> {
  const keysDir = mkdtempSync(join(tmpdir(), "tramp-mybanx-keys-"));
  const applicationKey = randomUUID();
  const clientKey = randomUUID();
  writeFileSync(join(keysDir, "mybanx-app.key"), `${applicationKey}\n`);
  writeFileSync(join(keysDir, "mybanx-client.key"), `${clientKey}\n`);
  let issued = 0;
  const liveRefresh = new Set<string>();

  const fake: FakeMybanx = {
    baseUrl: "",
    close: async () => undefined,
    hits: [],
    keysDir,
    applicationKey,
    clientKey,
    clock: { t: Date.parse("2026-12-16T09:00:00Z") },
    valid: new Set(),
    usedRefresh: [],
    reuseSeen: false,
    pages: new Map(),
    balance: { status: 200, body: { amount: 1731.4, currency: "EUR" } },
    override: null,
    holdRefresh: null,
  };

  const issue = (): { status: number; text: string } => {
    issued += 1;
    const bearer = `bearer-${issued}-${randomUUID()}`;
    const refreshToken = `refresh-${issued}-${randomUUID()}`;
    fake.valid.add(bearer);
    liveRefresh.add(refreshToken);
    const validUntil = new Date(fake.clock.t + TWO_HOURS).toISOString();
    return { status: 200, text: JSON.stringify({ validUntil, bearer, refreshToken, executionId: randomUUID() }) };
  };

  const route = async (hit: Hit): Promise<{ status: number; text: string }> => {
    const custom = fake.override?.(hit) ?? null;
    if (custom !== null) return custom;
    if (hit.method === "POST" && hit.path === "/v2/auth") {
      if (hit.body?.applicationKey !== applicationKey || hit.body?.clientKey !== clientKey) return { status: 401, text: "Invalid credentials" };
      return issue();
    }
    if (hit.method === "POST" && hit.path === "/v2/auth/refresh") {
      if (fake.holdRefresh !== null) await fake.holdRefresh;
      const sent = String(hit.body?.refreshToken ?? "");
      if (fake.usedRefresh.includes(sent)) {
        fake.reuseSeen = true;
        liveRefresh.clear();
        return { status: 401, text: "Invalid refresh token" };
      }
      fake.usedRefresh.push(sent);
      if (!liveRefresh.delete(sent)) return { status: 401, text: "Invalid refresh token" };
      return issue();
    }
    const bearer = hit.authorization?.replace(/^Bearer /, "") ?? "";
    if (!fake.valid.has(bearer)) return { status: 401, text: "" };
    if (hit.method !== "GET") return { status: 405, text: "Method not allowed" };
    if (hit.path === "/v2/companies/bankaccounts") {
      return { status: 200, text: JSON.stringify([{ id: ACCOUNT_ID, account: IBAN, currency: "EUR", validUntil: null }]) };
    }
    if (hit.path === `/v2/bankaccounts/${ACCOUNT_ID}/balances`) {
      return { status: fake.balance.status, text: fake.balance.body === undefined ? "" : JSON.stringify(fake.balance.body) };
    }
    const page = /^\/v2\/bankaccounts\/([^/]+)\/transactions\/pages\/(\d+)\?pageSize=200$/.exec(hit.path);
    if (page !== null && page[1] === ACCOUNT_ID) {
      const rows = fake.pages.get(Number(page[2]));
      return rows === undefined ? { status: 204, text: "" } : { status: 200, text: JSON.stringify(rows) };
    }
    return { status: 404, text: `no route ${hit.path}` };
  };

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let text = "";
    req.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
    req.on("end", () => {
      const hit: Hit = {
        method: req.method ?? "",
        path: req.url ?? "",
        authorization: typeof req.headers.authorization === "string" ? req.headers.authorization : undefined,
        body: text === "" ? null : (JSON.parse(text) as Record<string, unknown>),
      };
      fake.hits.push(hit);
      void route(hit).then((reply) => {
        if (reply.status === 0) {
          res.destroy(); // a dropped connection: the caller gets no answer at all
          return;
        }
        res.writeHead(reply.status, { "content-type": reply.text.startsWith("[") || reply.text.startsWith("{") ? "application/json" : "text/plain" });
        res.end(reply.status === 204 ? undefined : reply.text);
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  fake.baseUrl = `http://127.0.0.1:${port}`;
  fake.close = () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return fake;
}
