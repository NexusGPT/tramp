// Protects docs/spec/multi-entity.md section 9, row 14: "A client's name leaks: rates job".
/**
 * Row (area file): The ECB rate job sends the organisation's name or an amount in its request; its request must carry no
 * organisation data.
 * Fails first on: the stub service (listFxRates answers 501 not_built).
 * Fails on the built service if: the job's request carries the organisation's or an entity's name, an id, or an amount.
 * Positive control: the job made at least one request (it ran), read from the ECB port's sink (handback until it exists).
 */
import { expect } from "vitest";
import { AURORE, DEMO_TODAY, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, expectBuilt, portLog, runAreaJobs, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["listFxRates"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent14");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-094 ENT-HR-14 the ECB rates job asks for rates and nothing about the organisation", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["listFxRates"]);
  await runAreaJobs(rig, "entities", { today: DEMO_TODAY, now: `${DEMO_TODAY}T16:30:00+01:00` });
  const requests = await portLog(rig, "ecb");
  expect(requests.length, "control: the job asked the ECB at least once").toBeGreaterThan(0);
  for (const r of requests) {
    const text = textOf(r);
    for (const word of ["Groupe Aurore", "Centre Aurore", "Centre Lumen", "Centre Cobalt", ORG, AURORE, "173140", "1731.40", "Garage Nordique"]) {
      expect(text, `an ECB request must not carry ${word}`).not.toContain(word);
    }
  }
});
