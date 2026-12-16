// Protects docs/spec/accounting-sync.md section 9, row 7: "The software's key leaks".
/**
 * Row (area file): `GET /v1/accounting/connections` and the event log after a connect must not contain the Odoo key
 * "k_test_7f3a…" anywhere. Section 5: the key is a stored secret (security-roles.md R17): encrypted, never in an answer,
 * a log or an event. The connect is the version 1 request POST /v1/connections, extended with kind `accounting`.
 * Fails first on: the stub service (listAccountingConnections answers 501 not_built).
 * Fails on the built service if: the key is echoed in an answer, written to an event's detail, or stored in clear.
 * Positive control: the connection is listed (provider odoo), so the absence is measured on the right record.
 */
import { expect } from "vitest";
import { AURORE, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["listAccountingConnections"]);

const KEY = "k_test_7f3a9c51e0b84d2f";
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync07");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-027 SYNC-HR-07 the Odoo key appears in no answer, no event and no stored row in clear", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["listAccountingConnections"]);
  const { marc } = await people(rig);
  const connect = await rig.call("POST", "/v1/connections", {
    token: marc.token,
    body: { entityId: AURORE, kind: "accounting", provider: "odoo", baseUrl: "http://127.0.0.1:9/odoo-fake", database: "groupe", remoteCompanyId: "1", key: KEY },
  });
  expect(connect.status, `the connect answers ${connect.status} ${connect.text.slice(0, 200)}`).toBeLessThan(300);
  expect(connect.text, "the connect answer must not echo the key").not.toContain("k_test_7f3a");

  const list = await callOp(rig, "listAccountingConnections", { who: marc, query: { entityId: AURORE } });
  expectStatus(list, 200, "Marc lists the accounting connections");
  expect(textOf(list.body), "control: the Odoo connection is listed").toContain("odoo");
  expect(list.text, "no key in the list").not.toContain("k_test_7f3a");

  const events = rig.sql(`SELECT action, detail::text FROM event_log WHERE organisation_id = '${ORG}'`);
  expect(events.length, "control: the connect wrote its event").toBeGreaterThan(0);
  expect(events.filter(([, detail]) => detail!.includes("k_test_7f3a")), "no event carries the key").toEqual([]);
  const clear = rig.sql(`SELECT count(*) FROM connection WHERE row_to_json(connection)::text LIKE '%k_test_7f3a%'`)[0]?.[0];
  expect(clear, "the key is not stored in clear on the connection row").toBe("0");
});
