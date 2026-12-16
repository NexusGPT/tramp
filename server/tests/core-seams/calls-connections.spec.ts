/**
 * core-seams-v2: organisation-level connections (svc-ai-cost seams 2 and 3). A connectionId with no entity is in
 * scope for a person who sees the whole organisation (CS-ORGCONN); POST /v1/connections hands a version 2 kind to the
 * part registered for it (CS-CONNKIND). The 0004 shape of connection is added to the scratch database. Needs a database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerConnectionKind } from "../../src/ports/index.js";
import { MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, type SignedIn } from "../high-risk/rig.js";
import { startCoreRig, type CoreRig } from "./core-rig.js";

const T = { timeout: TEST_TIMEOUT_MS };
let c: CoreRig;
let marc: SignedIn;
beforeAll(async () => {
  c = await startCoreRig("csconn");
  c.rig.sql(`ALTER TABLE connection ADD COLUMN IF NOT EXISTS organisation_id text, ALTER COLUMN entity_id DROP NOT NULL`); // 0004 already has both
  c.rig.sql(`INSERT INTO connection (id, entity_id, kind, provider, state, label, organisation_id) VALUES
    ('con_csorg00001', NULL, 'mailbox', 'gmail', 'connected', 'AI provider', 'org_demogroup'),
    ('con_csorg00002', NULL, 'mailbox', 'gmail', 'connected', 'AI provider', 'org_solo00001')`);
  marc = await c.rig.signIn(MARC);
}, RIG_TIMEOUT_MS);
afterAll(async () => c?.close());
const importFrom = (token: string, connectionId: string) => c.inject("POST", "/v1/ai-cost/imports", { token, body: JSON.stringify({ connectionId }), type: "application/json" });

describe("CS-ORGCONN a connection with no entity is in scope for organisation-wide people of its organisation only", () => {
  it("Marc (whole organisation) reaches it; Camille (two entities) and another organisation's connection answer 404", T, async () => {
    expect((await importFrom(marc.token, "con_csorg00001")).status).toBe(200);
    expect((await importFrom(c.camille.token, "con_csorg00001")).status).toBe(404);
    expect((await importFrom(marc.token, "con_csorg00002")).status).toBe(404);
  });
});

describe("CS-CONNKIND POST /v1/connections hands a version 2 kind to its registered part; bank and mailbox are unchanged", () => {
  it("501 until the kind is registered; then the part gets the whole body and the caller, and its answer is the response", T, async () => {
    const body = { kind: "ai_provider", provider: "anthropic", label: "Team key", secret: "sk-test-not-a-key-0000", config: { mayLock: false } };
    const start = () => c.rig.call("POST", "/v1/connections", { token: marc.token, body });
    const before = await start();
    expect([before.status, (before.body as { error: { code: string } }).error.code]).toEqual([501, "not_built"]);
    const seen: unknown[] = [];
    c.undo.push(registerConnectionKind("ai_provider", {
      start: async (ctx, b) => (seen.push([ctx.session?.personId, b]), { connection: { id: "con_csai000001", kind: "ai_provider", label: b.label }, authorise: null }),
    }));
    const made = await start();
    expect([made.status, made.body]).toEqual([201, { connection: { id: "con_csai000001", kind: "ai_provider", label: "Team key" }, authorise: null }]);
    expect(seen).toEqual([[marc.personId, body]]);
    expect((await c.rig.call("POST", "/v1/connections", { token: marc.token, body: { kind: "bank", provider: "kbc" } })).status, "a bank link still needs its entity").toBe(400);
  });
});
