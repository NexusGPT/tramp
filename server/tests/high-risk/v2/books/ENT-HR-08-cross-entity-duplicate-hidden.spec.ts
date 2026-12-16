// Protects docs/spec/multi-entity.md section 9, row 8: "Wrong person's data: a cross-entity duplicate".
/**
 * Row (area file): Camille sees the Lumen side of the Imprimerie Wallonne duplicate; she must not see the row at all.
 * Fails first on: the stub service (listIntercompany answers 501 not_built).
 * Fails on the built service if: a cross-entity row is shown to a member of one of its entities.
 * Positive controls: Marc sees the row (both payments); Camille's list still holds her own Aurore pair (Lumiere Print).
 */
import { expect } from "vitest";
import { AURORE, AURORE_IBAN, DEMO_TODAY, LUMEN, LUMEN_IBAN, MV_LUMIERE_2, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, expectBuilt, expectStatus, people, runAreaJobs, seedMovement, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["listIntercompany"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent08");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-088 ENT-HR-08 Camille never sees a paid-twice row that holds a Lumen payment", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["listIntercompany"]);
  const aur = seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-03", cents: 41800, counterparty: "Imprimerie Wallonne", reference: "F-2026-311" });
  const lum = seedMovement(rig, { n: 2, entityId: LUMEN, iban: LUMEN_IBAN, date: "2026-11-05", cents: 41800, counterparty: "Imprimerie Wallonne", reference: "F-2026-311" });
  const { camille, marc } = await people(rig);
  await runAreaJobs(rig, "entities", { today: DEMO_TODAY, now: `${DEMO_TODAY}T08:00:00+01:00` });

  const all = await rig.call("GET", "/v1/duplicates", { token: marc.token });
  expectStatus(all, 200, "Marc lists paid twice");
  expect(textOf(all.body).includes(aur) && textOf(all.body).includes(lum), "control: Marc sees the cross-entity row").toBe(true);
  const hers = await rig.call("GET", "/v1/duplicates", { token: camille.token });
  expectStatus(hers, 200, "Camille lists paid twice");
  expect(textOf(hers.body), "control: Camille sees her own Aurore pair").toContain(MV_LUMIERE_2);
  expect(textOf(hers.body), "no Lumen payment").not.toContain(lum);
  expect(textOf(hers.body), "and not the row at all (its Aurore side either)").not.toContain(aur);
});
