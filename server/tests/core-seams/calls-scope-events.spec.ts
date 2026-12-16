/**
 * core-seams-v2: scope resolvers by path name and id prefix (CS-SCOPE), the event row of every write (CS-EVENTS),
 * the registrar's status and database (CS-REGISTRAR), the raw-body and form parsers (CS-PARSERS).
 * Through the core of a real app on a database at 0003. Needs TRAMP_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerScopeResolver } from "../../src/ports/index.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, count } from "../high-risk/rig.js";
import { startCoreRig, type CoreRig } from "./core-rig.js";

const T = { timeout: TEST_TIMEOUT_MS };
let c: CoreRig;
beforeAll(async () => {
  c = await startCoreRig("csscope");
}, RIG_TIMEOUT_MS);
afterAll(async () => c?.close());
const asCamille = (method: string, url: string) => c.inject(method, url, { token: c.camille.token, ...(method === "DELETE" || method === "GET" ? {} : { body: "{}", type: "application/json" }) });
const rows = (action: string) => c.rig.sql(`SELECT record_id, actor_type FROM event_log WHERE action = '${action}'`);

describe("CS-SCOPE {cardId} is ask cards (acd_, svc-ai-helpers) and bank cards (bc_, svc-expenses)", () => {
  it("each id reaches its own part; an id of no registered prefix is 404", T, async () => {
    const asked: string[] = [];
    c.undo.push(registerScopeResolver("cardId", async ({ id }) => (asked.push(`ai-helpers ${id}`), true), { prefixes: ["acd"] }));
    c.undo.push(registerScopeResolver("cardId", async ({ id }) => (asked.push(`expenses ${id}`), true), { prefixes: ["bc"] }));
    const [ask, bank] = [await asCamille("POST", "/v1/ask/cards/acd_0123456789/run"), await asCamille("PATCH", "/v1/cards/bc_0123456789")];
    expect([ask.status, bank.status], "a part skipped at load answers 404 for its cards").toEqual([200, 200]);
    expect(asked).toEqual(["ai-helpers acd_0123456789", "expenses bc_0123456789"]);
    expect((await asCamille("PATCH", "/v1/cards/xyz_0123456789")).status).toBe(404);
  });
  it("a resolver answering false (another organisation's record) gives not_found and the handler never runs", T, async () => {
    c.undo.push(registerScopeResolver("cardId", async () => false, { prefixes: ["crf"] }));
    const a = await asCamille("PATCH", "/v1/cards/crf_0123456789");
    expect([a.status, (a.body as { error: { code: string } }).error.code]).toEqual([404, "not_found"]);
  });
});

describe("CS-SCOPE limitId (ai-cost alim_, budgets lim_) and reconciliationId (ai-cost airc_, close rcn_)", () => {
  it("each id reaches the part of its prefix through the core", T, async () => {
    const asked: string[] = [];
    const part = (name: string) => async ({ id }: { id: string }) => (asked.push(`${name} ${id}`), true);
    c.undo.push(registerScopeResolver("limitId", part("ai-cost"), { prefixes: ["alim"] }), registerScopeResolver("limitId", part("budgets"), { prefixes: ["lim"] }));
    c.undo.push(registerScopeResolver("reconciliationId", part("ai-cost"), { prefixes: ["airc"] }), registerScopeResolver("reconciliationId", part("close"), { prefixes: ["rcn"] }));
    const answers = [
      await asCamille("DELETE", "/v1/ai-cost/limits/alim_0123456789"), await asCamille("GET", "/v1/limits/lim_0123456789"),
      await asCamille("POST", "/v1/ai-cost/charges/airc_0123456789/decision"), await asCamille("GET", "/v1/reconciliations/rcn_0123456789"),
    ];
    expect(answers.map((a) => [a.status, (a.body as { area: string }).area])).toEqual([[200, "ai-cost"], [200, "budgets"], [200, "ai-cost"], [200, "close"]]);
    expect(asked).toEqual(["ai-cost alim_0123456789", "budgets lim_0123456789", "ai-cost airc_0123456789", "close rcn_0123456789"]);
  });
});

describe("CS-EVENTS every version 2 write files its event row, except the core's compute-only list", () => {
  it("removeShare (a read_reports right) and createCreditNote write a row; exportReport one on the organisation; runReport none", T, async () => {
    // The reports part registers the {shareId} resolver (prefix shr) when its route file loads, so the share exists for
    // real: Camille shared it, and the resolver of the landed part finds it. A test resolver of the same name is refused.
    c.rig.sql(`INSERT INTO share (id, organisation_id, subject_type, subject_id, access, recipient_person_id, shared_by, access_mode, created_at)
      VALUES ('shr_0123456789', '${c.camille.organisationId}', 'report', 'rpt_0123456789', 'view', '${c.camille.personId}', '${c.camille.personId}', 'sender_view', now())`);
    // A stand-in resolver only while no landed part owns the prefix; once reports is landed its own resolver answers.
    try { c.undo.push(registerScopeResolver("shareId", async () => true, { prefixes: ["shr"] })); } catch { /* the reports part's resolver is registered */ }
    expect((await asCamille("DELETE", "/v1/shares/shr_0123456789")).status).toBe(200);
    expect((await asCamille("POST", "/v1/credit-notes")).status).toBe(201);
    expect((await asCamille("POST", "/v1/reports/export")).status).toBe(200);
    expect((await asCamille("POST", "/v1/reports/run")).status).toBe(200);
    expect([rows("removeShare"), rows("createCreditNote"), rows("exportReport")]).toEqual([
      [["shr_0123456789", "person"]],
      [["cn_0123456789", "person"]],
      [[c.camille.organisationId, "person"]],
    ]);
    expect(count(c.rig, `SELECT count(*) FROM event_log WHERE action = 'runReport'`)).toBe(0);
  });
  it("CS-REGISTRAR createDashboard answers 201 from the table, its route file sees the database, one row", T, async () => {
    const made = await asCamille("POST", "/v1/dashboards");
    expect([made.status, made.body]).toEqual([201, { id: "dsh_0123456789", hasDb: true }]);
    expect(rows("createDashboard")).toEqual([["dsh_0123456789", "person"]]);
  });
});

describe("CS-PARSERS /v1/inbound/* keeps its raw body; a form-encoded body is parsed", () => {
  it("Slack's form body and a JSON body reach the handler parsed, with their exact bytes beside them", T, async () => {
    const form = await c.inject("POST", "/v1/inbound/slack", { body: "command=%2Ftramp&text=hello+there&text=last", type: "application/x-www-form-urlencoded" });
    expect([form.status, form.body]).toEqual([200, { raw: "command=%2Ftramp&text=hello+there&text=last", body: { command: "/tramp", text: "last" } }]);
    const json = await c.inject("POST", "/v1/inbound/slack", { body: '{ "type":"url_verification" }', type: "application/json" });
    expect(json.body).toEqual({ raw: '{ "type":"url_verification" }', body: { type: "url_verification" } });
  });
});
