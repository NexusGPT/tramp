import { afterAll, beforeAll, expect, it } from "vitest";
import { COBALT, COBALT_IBAN, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, laneId, people, seedCoding, seedLedgerField, seedMovement } from "../../high-risk/v2/books/kit.js";
import type { Rig } from "../../high-risk/v2/books/kit.js";
import { expectCode } from "./bar-kit.js";
import { seedConnection, syncRig } from "./setup.js";

// docs/spec/accounting-sync.md section 3, SYNC-25 (P1). Check that can fail: "Reset of the 3 Nov export puts its 12 rows
// back in Ready to export".
let rig: Rig;
beforeAll(async () => {
  ({ rig } = await syncRig("p125"));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const readyIds = async (who: never) => {
  const a = await callOp(rig, "listSyncItems", { who, query: { entityId: COBALT, state: "ready" } });
  expectStatus(a, 200, "Ready to export");
  return (a.body as { items: Array<{ subjectId: string }> }).items.map((r) => r.subjectId).sort();
};

it("SYNC-25 the 3 Nov export marks its 12 rows synced; Reset puts the 12 back in Ready to export", { timeout: TEST_TIMEOUT_MS }, async () => {
  seedLedgerField(rig);
  seedConnection(rig, { id: laneId("con", 25), entityId: COBALT, provider: "file", remoteCompanyId: null });
  const rows = Array.from({ length: 12 }, (_, i) => seedMovement(rig, { n: 70 + i, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-03", cents: 2500 + i, counterparty: `Fournisseur ${i}` }));
  rows.forEach((mv, i) => seedCoding(rig, { n: 70 + i, entityId: COBALT, subjectId: mv, state: "ready" }));
  const { marc } = await people(rig);
  expect(await readyIds(marc as never), "control: 12 rows ready").toEqual([...rows].sort());

  const preview = await callOp(rig, "exportItems", { who: marc, body: { entityId: COBALT, subjectKind: "bank_movement", itemIds: null, allReady: true, layoutId: null, choice: "just_download" } });
  expectStatus(preview, 200, "Just download");
  expect(await readyIds(marc as never), "Just download marks nothing").toHaveLength(12);

  const exp = await callOp(rig, "exportItems", { who: marc, body: { entityId: COBALT, subjectKind: "bank_movement", itemIds: null, allReady: true, layoutId: null, choice: "mark_as_synced" } });
  expectStatus(exp, 200, "Export and mark as synced, 3 Nov");
  expect(exp.body, "12 rows in the file").toMatchObject({ rows: 12 });
  const link = (exp.body as { file: { url: string } }).file.url;
  const file = await rig.call("GET", link.replace(/^https?:\/\/[^/]+/, ""));
  expectStatus(file, 200, "the file link works");
  expect(file.text.trim().split(/\r?\n/).length, "a header and 12 rows").toBe(13);
  expect(await readyIds(marc as never), "the rows left Ready to export").toEqual([]);
  const exportId = (exp.body as { id: string }).id;

  const history = await callOp(rig, "listExports", { who: marc, query: { entityId: COBALT } });
  expect((history.body as { items: Array<{ id: string; state: string }> }).items.map((x) => [x.id, x.state]), "two history rows, the marked one first or second").toContainEqual([exportId, "exported"]);

  expectStatus(await callOp(rig, "resetExport", { who: marc, params: { exportId } }), 200, "Marc resets the 3 Nov export");
  expect(await readyIds(marc as never), "the 12 rows are back in Ready to export").toEqual([...rows].sort());
  const twice = await callOp(rig, "resetExport", { who: marc, params: { exportId } });
  expectCode(twice, 409, "conflict", "a reset export answers conflict");
});
