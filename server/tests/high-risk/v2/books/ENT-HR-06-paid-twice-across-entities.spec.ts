// Protects docs/spec/multi-entity.md section 9, row 6: "Money lost: a cross-entity double payment unseen".
/**
 * Row (area file): Imprimerie Wallonne "F-2026-311" €418.00 paid by Lumen on 3 Nov and Cobalt on 5 Nov makes no
 * paid-twice row; it must make one. (The version 1 duplicate table holds one entity per row: this area adds the
 * cross-entity case.)
 * Fails first on: the stub service (listIntercompany answers 501 not_built).
 * Fails on the built service if: duplicates are searched within one entity only.
 * Positive control: Marc's paid-twice list holds the demo seed's Lumiere Print pair (the list reads duplicates).
 */
import { expect } from "vitest";
import { COBALT, COBALT_IBAN, DEMO_TODAY, LUMEN, LUMEN_IBAN, MV_LUMIERE_2, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, runAreaJobs, seedMovement, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["listIntercompany"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent06");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-086 ENT-HR-06 one invoice paid by Lumen and by Cobalt makes a paid-twice row", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["listIntercompany"]);
  const lumenMv = seedMovement(rig, { n: 1, entityId: LUMEN, iban: LUMEN_IBAN, date: "2026-11-03", cents: 41800, counterparty: "Imprimerie Wallonne", reference: "F-2026-311" });
  const cobaltMv = seedMovement(rig, { n: 2, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-05", cents: 41800, counterparty: "Imprimerie Wallonne", reference: "F-2026-311" });
  const { marc } = await people(rig);
  await runAreaJobs(rig, "entities", { today: DEMO_TODAY, now: `${DEMO_TODAY}T08:00:00+01:00` });

  const list = await rig.call("GET", "/v1/duplicates", { token: marc.token });
  expectStatus(list, 200, "Marc lists paid twice");
  expect(textOf(list.body), "control: the list holds the demo Lumiere Print pair").toContain(MV_LUMIERE_2);
  const text = textOf(list.body);
  expect(text.includes(lumenMv) && text.includes(cobaltMv), "a paid-twice row holds the Lumen and the Cobalt payments").toBe(true);
  expectStatus(await callOp(rig, "listIntercompany", { who: marc, query: { month: "2026-11" } }), 200, "the intercompany list reads");
});
