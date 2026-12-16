import { readFileSync } from "node:fs";
import { CONTRACT_VERSION } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CAMILLE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, expectStatus, startRig, type Rig, type SignedIn } from "../../high-risk/rig.js";

/**
 * SPEC SOURCE: docs/spec/mobile-app.md 6.1 (getAppInfo, getWidget, listDocumentUses), APP-09, APP-22 and section 9
 * row 12. The REAL service on its own scratch database with the demo seed. The capture requests are in
 * captures.spec.ts, team spending in team.spec.ts, GET /v1/todo in todo.spec.ts.
 */
let rig: Rig;
let camille: SignedIn;
const body = (a: { body: unknown }) => a.body as Record<string, unknown> & { error?: { code?: string; message?: string } };

beforeAll(async () => {
  rig = await startRig({ name: "mobilehome", seed: true });
  camille = await rig.signIn(CAMILLE);
}, RIG_TIMEOUT_MS);
afterAll(async () => rig?.close(), RIG_TIMEOUT_MS);

describe("the requests of mobile-home on the served service", () => {
  it("SVC-MOBILE-HOME-030 GET /v1/app answers with no session: the organisation's name, the lowest app version, the server's version", async () => {
    const a = await rig.call("GET", "/v1/app");
    expectStatus(a, 200, "getAppInfo");
    expect(body(a)).toEqual({ organisationName: rig.sql("SELECT name FROM organisation ORDER BY created_at, id LIMIT 1")[0]?.[0], minAppVersion: "1.0.0", serverVersion: CONTRACT_VERSION });
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-031 the widget's Waiting count is Camille's shared number 1 of the contract's example (6)", async () => {
    const example = JSON.parse(readFileSync(new URL("../../../../contracts/examples/getTodo.camille.json", import.meta.url), "utf8")) as { waiting: { count: number } };
    const w = await rig.call("GET", "/v1/widget?kind=waiting", { token: camille.token });
    expectStatus(w, 200, "getWidget waiting");
    expect(body(w)).toMatchObject({ label: "Waiting on you", count: example.waiting.count });
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-032 high-risk 12: a budget line or a spending limit the person may not read answers not_found; one they may read gives its label", async () => {
    expect([(await rig.call("GET", "/v1/widget?kind=budget_line&id=bdl_aur6130", { token: camille.token })).status], "the seed's Aurore line").toEqual([200]);
    const lumenLine = await rig.call("GET", "/v1/widget?kind=budget_line&id=bdl_lum6130", { token: camille.token });
    expect([lumenLine.status, body(lumenLine).error?.code], "the seed's Lumen line").toEqual([404, "not_found"]);
    for (const [id, entity, owner] of [["lim_aurore0001", "ent_aurore01", "per_camille1"], ["lim_lumen00001", "ent_lumen001", "per_camille1"], ["lim_marcsaur01", "ent_aurore01", "per_marc0001"]]) {
      rig.sql(`INSERT INTO spend_limit (id, organisation_id, entity_id, owner_id, purpose, amount_cents, amount_currency, interval, counts_pay_backs, counts_bank, bank_card_ids, shared, allowed_supplier_ids, blocked_supplier_ids, alert_tolerance_percent, keeps_own_settings, ai_check_exempt, state)
        VALUES ('${id}', 'org_demogroup', '${entity}', '${owner}', 'Team lunches ${id}', 50000, 'EUR', 'monthly', false, true, '{}', false, '{}', '{}', 0, false, false, 'active')`);
    }
    const own = await rig.call("GET", "/v1/widget?kind=spend_limit&id=lim_aurore0001", { token: camille.token });
    expect([own.status, body(own).label]).toEqual([200, "Team lunches lim_aurore0001"]);
    for (const id of ["lim_lumen00001", "lim_marcsaur01"]) {
      const a = await rig.call("GET", `/v1/widget?kind=spend_limit&id=${id}`, { token: camille.token });
      expect([a.status, body(a).error?.code], `${id}: another entity, or another person's limit in her entity`).toEqual([404, "not_found"]);
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-033 APP-09: a file used on two payments lists both, found by the same SHA-256; a document out of scope is not found", async () => {
    const [mv1, mv2] = rig.sql(`SELECT id FROM movement WHERE entity_id = 'ent_aurore01' ORDER BY id LIMIT 2`).map((r) => String(r[0]));
    const bytes = Buffer.from("tramp test receipt: Carrefour Market 18,40", "utf8");
    for (const [n, mv] of [["1", mv1], ["2", mv2]] as const) {
      // the same bytes under two keys, through the files port this copy uses (disk, database or S3)
      await rig.ports.files.put({ key: `test/uses-${n}`, bytes, contentType: "image/jpeg" });
      rig.sql(`INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_by, created_at) SELECT 'doc_usestest0${n}', 'ent_aurore01', 'test/uses-${n}', 'receipt.jpg', 'image/jpeg', source, read, created_by, created_at FROM document WHERE entity_id = 'ent_aurore01' ORDER BY id LIMIT 1`);
      rig.sql(`INSERT INTO pair (id, entity_id, movement_id, document_id, rule, state, confirmed_by, confirmed_at, created_at) VALUES ('pair_usestest0${n}', 'ent_aurore01', '${mv}', 'doc_usestest0${n}', 'test', 'confirmed', 'per_camille1', now(), now())`);
    }
    const a = await rig.call("GET", "/v1/documents/doc_usestest01/uses", { token: camille.token });
    expectStatus(a, 200, "listDocumentUses");
    const ids = (body(a).uses as Array<{ subjectType: string; subjectId: string }>).filter((u) => u.subjectType === "movement").map((u) => u.subjectId).sort();
    expect(ids).toEqual([mv1, mv2].sort());
    const [lumenDoc] = rig.sql(`SELECT id FROM document WHERE entity_id = 'ent_lumen001' ORDER BY id LIMIT 1`)[0] ?? [];
    const out = await rig.call("GET", `/v1/documents/${lumenDoc}/uses`, { token: camille.token });
    expect(out.status).toBe(404);
  }, TEST_TIMEOUT_MS);

});
