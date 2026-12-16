/**
 * HR-CASH-07, docs/spec/cash-forecast.md section 9, row "A saved view leaks another person's filters":
 * "Camille calling dashboards.md's `GET /v1/views?tableKey=bank_movements` never receives Marc's view;
 * `PATCH /v1/views/{Marc's view id}` answers `not_found`." (Shared with REP-29.)
 *
 * Red on the stubs: createView answers 501 not_built.
 * Positive control: Marc's own list holds his view.
 */
import { expect } from "vitest";
import { call, done, hr, objects, refused, signInCamille, signInMarc } from "../kit.js";

hr("HR-CASH-07", "cash-forecast.md", "A saved view leaks another person's filters", ["createView", "listViews", "updateView"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const created = await call(rig, marc, "createView", { body: { tableKey: "bank_movements", surface: "web", name: "Marc: large Lumen debits", filters: [{ field: "amount", op: "gte", value: 100000 }, { field: "accountIban", op: "eq", value: "BE68 7700 0000 5530" }] } }); // views are private (dashboards.md:46)
  done(created, "createView", "Marc saves a private view");
  const viewId = String(objects(created.body, (o) => typeof o.id === "string")[0]?.id ?? "");
  expect((await call(rig, marc, "listViews", { query: { tableKey: "bank_movements" } })).text, "control: Marc's list holds it").toContain(viewId);
  const hers = await call(rig, camille, "listViews", { query: { tableKey: "bank_movements" } });
  done(hers, "listViews", "Camille lists her views");
  expect(hers.text, "Camille never receives Marc's view").not.toContain(viewId);
  expect(hers.text, "nor his filters").not.toContain("large Lumen debits");
  refused(await call(rig, camille, "updateView", { params: { viewId }, body: { name: "mine now" } }), "not_found", "Camille edits Marc's view");
});
