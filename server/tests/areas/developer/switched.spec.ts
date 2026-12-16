import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listRows } from "../../../src/areas/developer/adapters/custom-row-store.js";
import { loadSession } from "../../../src/core/index.js";
import { expectStatus, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { SignedIn } from "../../high-risk/rig.js";
import { seedApp, startDevRig } from "./setup.js";
import type { DevRig } from "./setup.js";

/** The routes switched on when 0003 gained the developer stores: custom records, trust, directory, the delivery log. */
let t: DevRig;
let marc: SignedIn;
beforeAll(async () => {
  t = await startDevRig("switched");
  marc = await t.rig.signIn(MARC);
}, RIG_TIMEOUT_MS);
afterAll(async () => t?.close(), RIG_TIMEOUT_MS);

const errorOf = (a: { status: number; body: unknown }) => [a.status, (a.body as { error?: { code?: string } }).error?.code];

describe("custom records (DEV-42, DEV-43)", () => {
  it("DEV-42 a number column refuses \"abc\" with invalid", async () => {
    const T = "/v1/custom-records/tables";
    expectStatus(await t.rig.call("POST", T, { token: marc.token, body: { kind: "native_extension", apiName: "person_extra", label: "People", nativeTable: "person" } }), 201, "createCustomTable");
    expectStatus(await t.rig.call("POST", `${T}/person_extra/columns`, { token: marc.token, body: { apiName: "badge", label: "Badge", type: "number" } }), 201, "addCustomColumn");
    const bad = await t.rig.call("PUT", `${T}/person_extra/rows`, { token: marc.token, body: { rows: [{ nativeRecordId: t.ids.camille, values: { badge: "abc" } }] } });
    expect(errorOf(bad)).toEqual([400, "invalid"]);
    expectStatus(await t.rig.call("PUT", `${T}/person_extra/rows`, { token: marc.token, body: { rows: [{ nativeRecordId: t.ids.camille, values: { badge: 7 } }] } }), 200, "setCustomRows");
  }, TEST_TIMEOUT_MS);

  it("DEV-43 two rows with the same external key answer conflict", async () => {
    const T = "/v1/custom-records/tables";
    expectStatus(await t.rig.call("POST", T, { token: marc.token, body: { kind: "custom", apiName: "projects", label: "Projects" } }), 201, "createCustomTable");
    expect(errorOf(await t.rig.call("POST", T, { token: marc.token, body: { kind: "custom", apiName: "projects", label: "Again" } }))).toEqual([409, "conflict"]);
    const set = await t.rig.call("PUT", `${T}/projects/rows`, { token: marc.token, body: { rows: [{ externalKey: "P-1", values: {} }, { externalKey: "P-2", values: {} }] } });
    expectStatus(set, 200, "setCustomRows");
    const second = (set.body as { items: Array<{ id: string }> }).items[1]?.id as string;
    expect(errorOf(await t.rig.call("PATCH", `${T}/projects/rows/${second}`, { token: marc.token, body: { externalKey: "P-1" } }))).toEqual([409, "conflict"]);
  }, TEST_TIMEOUT_MS);

  it("section 9: an Aurore member's scope lists no person scoped to Cobalt only", async () => {
    const yann = t.rig.sql(`SELECT id FROM person WHERE email = 'yann@centres-example.test'`)[0]?.[0] as string;
    const T = "/v1/custom-records/tables";
    expectStatus(await t.rig.call("PUT", `${T}/person_extra/rows`, { token: marc.token, body: { rows: [{ nativeRecordId: yann, values: { badge: 9 } }] } }), 200, "setCustomRows");
    const table = t.rig.sql(`SELECT id FROM custom_table WHERE api_name = 'person_extra'`)[0]?.[0] as string;
    const camille = (await loadSession(t.db, t.ids.camille))!.session;
    const seen = await listRows(t.db.pool, t.ids.org, { id: table, nativeTable: "person" }, { entityIds: camille.entityIds, after: null, pageSize: 100 });
    expect(seen.map((r) => r.nativeRecordId)).toContain(t.ids.camille);
    expect(seen.map((r) => r.nativeRecordId)).not.toContain(yann);
  }, TEST_TIMEOUT_MS);
});

describe("trust, directory and the delivery log", () => {
  it("DEV-36 an issuer added before any domain is verified stays disabled; a domain starts waiting with its TXT value", async () => {
    const domain = await t.rig.call("POST", "/v1/developer/domains", { token: marc.token, body: { domain: "centres-example.test" } });
    expectStatus(domain, 201, "addDomain");
    expect(domain.body).toMatchObject({ state: "waiting", txtValue: expect.stringMatching(/^tramp-verify=/) });
    const issuer = await t.rig.call("POST", "/v1/developer/issuers", { token: marc.token, body: { issuerUrl: "https://claude.example/org", kind: "claude" } });
    expectStatus(issuer, 201, "addIssuer");
    expect((issuer.body as { state: string }).state).toBe("disabled");
    expect(errorOf(await t.rig.call("POST", "/v1/developer/issuers", { token: marc.token, body: { issuerUrl: "http://claude.example", kind: "claude" } }))).toEqual([400, "invalid"]);
    expect(((await t.rig.call("GET", "/v1/developer/issuers", { token: marc.token })).body as { items: unknown[] }).items.length).toBe(1);
  }, TEST_TIMEOUT_MS);

  it("DEV-46 an application without a security contact cannot move to listing; DEV-47 a suggestion is stored", async () => {
    const { app } = await seedApp(t.db, { org: t.ids.org, maker: t.ids.marc, grantTypes: ["client_credentials"], scopes: ["bills:read"] });
    expect(errorOf(await t.rig.call("PUT", `/v1/developer/apps/${app.id}/listing`, { token: marc.token, body: { stage: "listing" } }))).toEqual([400, "invalid"]);
    expectStatus(await t.rig.call("PUT", `/v1/developer/apps/${app.id}/listing`, { token: marc.token, body: { stage: "listing", contact: "security@lumen.example" } }), 200, "saveListing");
    expectStatus(await t.rig.call("POST", "/v1/apps/suggestions", { token: marc.token, body: { name: "Payroll bridge", why: "monthly pay" } }), 200, "suggestApp");
    expect(t.rig.sql(`SELECT count(*) FROM app_suggestion WHERE name = 'Payroll bridge'`)[0]?.[0]).toBe("1");
  }, TEST_TIMEOUT_MS);
  it("DEV-33 AI access per role is a view over role.actions; a role with fixed AI actions answers invalid", async () => {
    t.rig.sql(`INSERT INTO role (id, organisation_id, name, kind, actions, fixed_actions, scopable) VALUES
      ('rol_custom0001', '${t.ids.org}', 'Site lead', 'base', ARRAY['read'], NULL, true),
      ('rol_fixed00001', '${t.ids.org}', 'Owner', 'base', ARRAY['read','connect_ai_tool','manage_ai_tools'], ARRAY['connect_ai_tool','manage_ai_tools'], false)`);
    const set = await t.rig.call("PUT", "/v1/developer/ai-access", { token: marc.token, body: { roles: [{ roleId: "rol_custom0001", access: "own" }] } });
    expectStatus(set, 200, "setAiAccess");
    expect((set.body as { roles: Array<{ roleId: string; access: string }> }).roles).toContainEqual(expect.objectContaining({ roleId: "rol_custom0001", access: "own" }));
    expect(t.rig.sql(`SELECT array_to_string(actions, ',') FROM role WHERE id = 'rol_custom0001'`)[0]?.[0]).toBe("read,connect_ai_tool");
    expect(errorOf(await t.rig.call("PUT", "/v1/developer/ai-access", { token: marc.token, body: { roles: [{ roleId: "rol_fixed00001", access: "none" }] } }))).toEqual([400, "invalid"]);
  }, TEST_TIMEOUT_MS);
});
