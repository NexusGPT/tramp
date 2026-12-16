/**
 * core-seams-v2 CS-BANK: the MyBanx adapter maps createPayment's requestedDate (BILL-53) and instant (BILL-61) to the
 * bank's CreatePayment fields dateExecution and isInstant (connectors/nexus/mybanx.openapi.json, myBanks.API.DTO.Payment).
 * A local stand-in for the platform answers; nothing leaves the machine. Red on f972fb6 (isInstant was always false).
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FAKE_AURORE_IBAN, createNexusBank } from "../../src/adapters/bank/index.js";

const fixtures = join(fileURLToPath(new URL("../../src/adapters/bank/fixtures", import.meta.url)));
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(fixtures, name), "utf8"));
const TOOL = "11111111-1111-4111-8111-111111111111";
const inputs: Array<Record<string, unknown>> = [];
let server: Server;
let baseUrl = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    let text = "";
    req.on("data", (c: Buffer) => (text += c.toString("utf8")));
    req.on("end", () => {
      const body = JSON.parse(text === "" ? "{}" : text) as { action?: string; input?: Record<string, unknown> };
      const result = body.action === "ListBankAccounts" ? fixture("mybanx-bankaccounts.json") : fixture("mybanx-payment-response.json");
      if (body.action === "CreatePayment" && body.input) inputs.push(body.input);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ success: true, data: { success: true, toolId: TOOL, action: body.action, result } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("CS-BANK the bank adapter maps the requested execution date and the instant switch", () => {
  it("requestedDate goes as dateExecution (that calendar day at noon UTC), instant as isInstant; absent, neither changes", async () => {
    const bank = createNexusBank({ client: { baseUrl, apiKey: "nxs_test_not_a_real_key", timeoutMs: 5_000 }, toolId: TOOL, senderEmail: "approver@example.test", redirectUrl: "https://tramp.example.test/payments/done", log: () => undefined });
    const payment = { fromIban: FAKE_AURORE_IBAN, toIban: "BE62 5100 0754 7060", beneficiary: "Elec Benelux Energie NV", amount: { cents: 109218, currency: "EUR" as const }, reference: "Invoice 1" };
    await bank.createPayment({ ...payment, idempotencyKey: "po_cs00000001", requestedDate: "2026-12-18", instant: true });
    await bank.createPayment({ ...payment, idempotencyKey: "po_cs00000002" });
    expect(inputs.map((i) => [i.dateExecution, i.isInstant])).toEqual([
      ["2026-12-18T12:00:00Z", true],
      [undefined, false],
    ]);
  });
});
