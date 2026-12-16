import { afterAll, beforeAll, expect, it } from "vitest";
import {
  COBALT, COBALT_IBAN, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, laneId, people, seedCoding, seedLedgerField, seedMovement, seedV2,
} from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";
import { expectCode } from "./bar-kit.js";
import { seedConnection, syncRig } from "./setup.js";

// docs/spec/accounting-sync.md section 3, SYNC-24 (P1). Check that can fail: "A missing 'Project' marked required keeps
// the row out of Ready to export and names the field".
let rig: Rig;
beforeAll(async () => {
  ({ rig } = await syncRig("p124"));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const PROJECT = laneId("af", 24);

it("SYNC-24 a file connection's chart upload, and a missing required 'Project' keeps the row out of Ready to export, named", { timeout: TEST_TIMEOUT_MS }, async () => {
  seedLedgerField(rig);
  seedConnection(rig, { id: laneId("con", 24), entityId: COBALT, provider: "file", remoteCompanyId: null });
  const { marc } = await people(rig);
  const chart = "code;name\n6120;Vehicle maintenance\n;No code here\n6150;Fuel\n";
  const up = await callOp(rig, "uploadChartFile", { who: marc, body: { entityId: COBALT, file: { fileName: "chart.csv", contentType: "text/csv", contentBase64: Buffer.from(chart).toString("base64") } } });
  expectStatus(up, 201, "Marc uploads the chart from the template");
  expect(up.body, "2 accounts read, the row with no code refused with its line").toMatchObject({ accounts: 2, refused: [{ line: 3, problem: "no code" }] });

  seedV2(rig, "accounting_field", {
    id: PROJECT, organisationId: ORG, entityId: COBALT, kind: "project", origin: "file", externalRef: "file:project", name: "Project", displayName: "Project", helperText: null,
    type: "text", state: "active", aiEligible: false, position: 2, guidance: null, defaultOptionId: null, splittable: false, appears: "required_to_sync", lockedUntilFieldId: null,
  });
  const withProject = seedMovement(rig, { n: 60, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-12", cents: 9900, counterparty: "Atelier Nord" });
  const without = seedMovement(rig, { n: 61, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-12", cents: 4400, counterparty: "Atelier Sud" });
  seedCoding(rig, { n: 60, entityId: COBALT, subjectId: withProject, state: "ready" });
  seedCoding(rig, { n: 61, entityId: COBALT, subjectId: without, state: "ready" });
  seedV2(rig, "coding_value", {
    id: laneId("cv", 600), organisationId: ORG, codingId: laneId("cod", 60), fieldId: PROJECT, optionId: null, text: "P-12", flag: null, date: null, source: "person",
    confidence: null, reason: null, readFrom: null, ruleId: null, setBy: "per_marc0001", setAt: "2026-11-17T09:12:00+01:00", aiOptionId: null, proposalId: null, outsideFilter: false,
  });

  const ready = await callOp(rig, "listSyncItems", { who: marc, query: { entityId: COBALT, state: "ready" } });
  expectStatus(ready, 200, "Marc opens Ready to export");
  const body = ready.body as { items: Array<{ subjectId: string }>; blocked: Array<{ subjectId: string; missing: string[] }> };
  expect(body.items.map((r) => r.subjectId), "control: the row with its Project is ready").toEqual([withProject]);
  expect(body.blocked, "the row without Project is out, and the field is named").toEqual([{ subjectId: without, entityId: COBALT, missing: ["Project"] }]);

  const picked = await callOp(rig, "exportItems", { who: marc, body: { entityId: COBALT, subjectKind: "bank_movement", itemIds: [without], allReady: false, layoutId: null, choice: "just_download" } });
  expectCode(picked, 400, "invalid", "exporting the incomplete row is refused");
  expect(picked.text, "and names the missing field").toContain("Project");
});
