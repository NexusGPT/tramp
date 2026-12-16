/**
 * core-seams-v2 CS-TOKEN: a registered token authenticator proves its bearer values; the token's own check runs
 * FIRST (before the scope and role checks), receives the route's operationId, scope and write flag, and a value it
 * cannot prove answers 401 even on a record that does not exist. Needs TRAMP_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSession, registerRolePolicy } from "../../src/core/access.js";
import type { CoreDatabase } from "../../src/core/database.js";
import { ApiFailure, registerTokenAuthenticator } from "../../src/ports/index.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../high-risk/rig.js";
import { startCoreRig, type CoreRig } from "./core-rig.js";

const T = { timeout: TEST_TIMEOUT_MS };
let c: CoreRig;
let readOnly = true;
const checks: Array<{ operationId: string | null; scope: string | null; write: boolean }> = [];
/** What the core asked, in order: the authenticator, the token's check, the role policy (CS-TOKEN-ROLE). */
const order: string[] = [];
const status = async (p: Promise<{ status: number; body: unknown }>) => {
  const a = await p;
  return [a.status, (a.body as { error?: { message: string } } | null)?.error?.message ?? null];
};

beforeAll(async () => {
  c = await startCoreRig("cstoken");
  c.undo.push(registerTokenAuthenticator({
    name: "core-seams-test",
    matches: (t) => t.startsWith("tramp_cs_tok_"),
    authenticate: async ({ db, token }) => {
      order.push("authenticate");
      const loaded = token === "tramp_cs_tok_good" ? await loadSession(db as CoreDatabase, c.camille.personId) : null;
      if (loaded === null) throw new ApiFailure("signed_out", "unknown developer token");
      const check = (call: { operationId: string | null; scope: string | null; write: boolean }) => {
        checks.push(call);
        order.push("check");
        if (readOnly && call.write) throw new ApiFailure("not_allowed", "this developer token is read-only");
      };
      return { ...loaded, actor: { type: "developer_key", id: "dap_cs00000001", tokenId: "dtk_cs00000001", actsForId: c.camille.personId }, check };
    },
  }));
}, RIG_TIMEOUT_MS);
afterAll(async () => c?.close());

const RO = "this developer token is read-only";
const json = { body: "{}", type: "application/json" };

describe("CS-TOKEN the token's check runs first and sees the route", () => {
  it("acts as its person; the check gets operationId, scope and write of each route", T, async () => {
    const me = await c.rig.call("GET", "/v1/me", { token: "tramp_cs_tok_good" });
    expect([me.status, (me.body as { person: { id: string } }).person.id]).toEqual([200, c.camille.personId]);
    expect(checks.at(-1)).toEqual({ operationId: "getMe", scope: null, write: false });
  });
  it("a refused token on a record that does not exist answers 403, never 404 (version 1 and version 2)", T, async () => {
    expect(await status(c.rig.call("POST", "/v1/bills/bill_cs00000000/approve", { token: "tramp_cs_tok_good", body: { warningsShown: [] } }))).toEqual([403, RO]);
    expect(await status(c.inject("PATCH", "/v1/cards/qqq_0123456789", { token: "tramp_cs_tok_good", ...json }))).toEqual([403, RO]);
    expect(checks.at(-1)).toEqual({ operationId: "updateCard", scope: null, write: true });
  });
  it("a value no authenticator can prove answers 401 on a missing record, version 1, version 2 and a dev_token route", T, async () => {
    expect((await c.rig.call("POST", "/v1/bills/bill_cs00000000/approve", { token: "tramp_cs_tok_bad", body: { warningsShown: [] } })).status).toBe(401);
    expect((await c.inject("PATCH", "/v1/cards/qqq_0123456789", { token: "tramp_cs_tok_bad", ...json })).status).toBe(401);
    expect((await c.inject("POST", "/v1/accounting/sync-results", { token: "tramp_cs_tok_bad", ...json })).status).toBe(401);
  });
  it("a valid token acting for a person who lacks the route's right: the token is proven and checked BEFORE the role check refuses", T, async () => {
    c.undo.push(registerRolePolicy({ name: "cs-recorder", order: -1000, decide: ({ action }) => (action === "approve_bill" ? (order.push("role"), "deny") : "abstain") }));
    const approve = () => status(c.rig.call("POST", "/v1/bills/bill_dt2026118/approve", { token: "tramp_cs_tok_good", body: { warningsShown: [] } }));
    order.length = 0;
    expect(await approve(), "a read-only token: its own refusal, the role never asked").toEqual([403, RO]);
    expect(order).toEqual(["authenticate", "check"]);
    readOnly = false;
    order.length = 0;
    expect(await approve(), "a writing token for a person without the right: the role refuses last").toEqual([403, "the role member may not approve_bill (role policy cs-recorder)"]);
    expect(order).toEqual(["authenticate", "check", "role"]);
    readOnly = true;
    c.undo.pop()?.();
  });
  it("a dev_token route: the core proves the token, the check gets the route's scope, the event row names the token", T, async () => {
    readOnly = false;
    expect((await c.inject("POST", "/v1/accounting/sync-results", { token: "tramp_cs_tok_good", ...json })).status).toBe(200);
    expect(checks.at(-1)).toEqual({ operationId: "reportSyncResults", scope: "accounting:write", write: true });
    expect(c.rig.sql(`SELECT actor_type, actor_id, token_id, acts_for_id, record_id FROM event_log WHERE action = 'reportSyncResults'`)).toEqual([
      ["developer_key", "dap_cs00000001", "dtk_cs00000001", c.camille.personId, c.camille.organisationId],
    ]);
  });
});
