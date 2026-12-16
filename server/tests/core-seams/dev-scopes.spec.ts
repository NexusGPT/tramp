/**
 * core-seams-v3 item 14: the developer interface of the expenses part (/dev/v1, EXP-51) hands each call's scope to the
 * token's check, as for the other developer routes (developer-platform.md 7.3: memos are expenses:*, receipts are
 * documents:*, the receipt opt-outs mailbox_opt_outs:*). The route table carries no scope for them. Needs TRAMP_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSession } from "../../src/core/access.js";
import type { CoreDatabase } from "../../src/core/database.js";
import { ApiFailure, registerTokenAuthenticator } from "../../src/ports/index.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../high-risk/rig.js";
import { startCoreRig, type CoreRig } from "./core-rig.js";

let c: CoreRig;
const checks: Array<{ operationId: string | null; scope: string | null; write: boolean }> = [];
beforeAll(async () => {
  c = await startCoreRig("csdevscope");
  c.undo.push(registerTokenAuthenticator({
    name: "core-seams-dev-scopes",
    matches: (t) => t.startsWith("tramp_cs_dev_"),
    authenticate: async ({ db }) => {
      const loaded = await loadSession(db as CoreDatabase, c.camille.personId);
      if (loaded === null) throw new ApiFailure("signed_out", "unknown developer token");
      return { ...loaded, check: (call: { operationId: string | null; scope: string | null; write: boolean }) => void checks.push(call) };
    },
  }));
}, RIG_TIMEOUT_MS);
afterAll(async () => c?.close());

describe("CS3-DEVSCOPE the /dev/v1 expense routes carry their scope", () => {
  it("expenses:read, documents:write and mailbox_opt_outs:write reach the token's check", { timeout: TEST_TIMEOUT_MS }, async () => {
    const t = { token: "tramp_cs_dev_one" };
    await c.inject("GET", "/dev/v1/expenses", t);
    await c.inject("POST", "/dev/v1/receipts", { ...t, body: "{}", type: "application/json" });
    await c.inject("DELETE", "/dev/v1/receipt-opt-outs", t);
    expect(checks).toEqual([
      { operationId: "listDevExpenses", scope: "expenses:read", write: false },
      { operationId: "createReceipt", scope: "documents:write", write: true },
      { operationId: "deleteReceiptOptOuts", scope: "mailbox_opt_outs:write", write: true },
    ]);
  });
});
