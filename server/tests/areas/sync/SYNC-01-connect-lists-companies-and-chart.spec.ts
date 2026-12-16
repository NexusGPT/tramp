import { afterAll, beforeAll, expect, it } from "vitest";
import { AURORE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, countOf, expectStatus, laneId, people } from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";
import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { expectCode } from "./bar-kit.js";
import { seedConnection, syncRig } from "./setup.js";

// docs/spec/accounting-sync.md section 3, SYNC-01 (P1). Check that can fail: "Connecting Centre Aurore to Odoo lists
// 3 companies to pick from and then shows '412 accounts read'".
let rig: Rig;
let software: FakeAccountingPort;
beforeAll(async () => {
  ({ rig, software } = await syncRig("p101"));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

it("SYNC-01 connecting Centre Aurore to Odoo lists 3 companies, then the pick shows 412 accounts read", { timeout: TEST_TIMEOUT_MS }, async () => {
  const con = seedConnection(rig, { id: laneId("con", 11), entityId: AURORE, provider: "odoo", remoteCompanyId: null, baseUrl: "http://127.0.0.1:9/odoo-fake" });
  await software.setCompanies(con, [
    { remoteId: "1", name: "Groupe Centres" },
    { remoteId: "2", name: "Centre Aurore SRL" },
    { remoteId: "3", name: "Centre Lumen SRL" },
  ]);
  const accounts = Array.from({ length: 412 }, (_, i) => ({ remoteId: String(9000 + i), code: String(600000 + i), name: `Account ${600000 + i}` }));
  await software.setChart(con, { lists: [{ kind: "ledger_account", remoteId: "account", name: "Ledger account", options: accounts }], journals: [{ remoteId: "7", name: "Bank", type: "bank" }] });
  const { marc } = await people(rig);

  const listed = await callOp(rig, "listAccountingConnections", { who: marc, query: { entityId: AURORE } });
  expectStatus(listed, 200, "Marc lists Aurore's accounting software");
  const row = (listed.body as { items: Array<{ id: string; companies?: Array<{ remoteId: string }> }> }).items.find((c) => c.id === con);
  expect(row?.companies?.map((c) => c.remoteId), "3 companies to pick from").toEqual(["1", "2", "3"]);

  const picked = await callOp(rig, "pickAccountingCompany", { who: marc, params: { connectionId: con }, body: { remoteCompanyId: "2" } });
  expectStatus(picked, 200, "Marc picks Centre Aurore SRL");
  expect((picked.body as { lists: { accounts: number } }).lists.accounts, "412 accounts read").toBe(412);
  expect((picked.body as { connection: { remoteCompanyId: string } }).connection.remoteCompanyId, "the company is stored").toBe("2");
  expect(countOf(rig, `SELECT count(*) FROM field_option WHERE external_ref LIKE 'odoo:9%' AND '${AURORE}' = ANY(entity_ids)`), "the 412 accounts are Aurore's options").toBe(412);
  expect(JSON.stringify(listed.body) + JSON.stringify(picked.body), "no secret in any answer").not.toMatch(/"secret"/);

  const unknown = await callOp(rig, "pickAccountingCompany", { who: marc, params: { connectionId: con }, body: { remoteCompanyId: "99" } });
  expectCode(unknown, 400, "invalid", "a company the software does not have is refused");
});
