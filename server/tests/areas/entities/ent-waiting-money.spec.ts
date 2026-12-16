// The second read of ebc66bd9 (plan-v2/review-svc-entities-tests-2.md), "Waiting summary": the waiting rows convert a
// foreign amount at the rate of ITS date (a bill's issue date, else its due date; a payment's date), never today's,
// and a person who holds only the second company of a cross-company pair keeps her own payment's document row.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCrossEntityDuplicates } from "../../../src/areas/entities/jobs/cross-entity-duplicates.js";
import { openDatabase } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import { waitingRows } from "../../../src/usecases/summarise-entity.js";
import { DEMO_TODAY, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";
import { AURORE, AURORE_IBAN, LUMEN, LUMEN_IBAN, lit, seedBill, seedMovement, seedStore, supplierId } from "../../high-risk/v2/books/kit.js";
import { seedFxRate } from "./rates.js";

let rig: Rig;
let db: CoreDatabase;
beforeAll(async () => {
  rig = await startRig({ name: "entwait", seed: true });
  const opened = openDatabase(rig.env, (m, e) => console.error(m, e.message));
  if (opened === null) throw new Error("the checks need the scratch database (TRAMP_DATABASE_URL)");
  db = opened;
  seedFxRate(rig, 91, "USD", "2026-11-10", 1_080_000); // the bill's date
  seedFxRate(rig, 92, "USD", "2026-11-13", 1_250_000); // a due date
  seedFxRate(rig, 93, "USD", DEMO_TODAY, 1_000_000); // today: never the one a bill of another day takes
  seedFxRate(rig, 94, "CHF", "2026-11-12", 931_200); // a payment's date
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close?.();
  await rig?.close();
});
const rowOf = async (entityIds: string[], recordId: string, wide = true) => (await waitingRows(db, entityIds, wide, DEMO_TODAY)).filter((r) => r.recordId === recordId);
const openItem = (n: number, entityId: string, movementId: string) =>
  seedStore(rig, "open_item", { id: `oi_entwait${String(n).padStart(4, "0")}`, entityId, movementId, state: "waiting", openedOn: "2026-11-12" });

describe("the waiting rows' euro values", () => {
  it("WAIT-1 a $1,200.00 bill of 10 Nov counts at the 10 Nov rate (€1,111.11), not today's (€1,200.00)", { timeout: TEST_TIMEOUT_MS }, async () => {
    const bill = seedBill(rig, { n: 901, entityId: AURORE, supplierId: supplierId(rig, "Papeterie Ouest"), cents: 120000, currency: "USD", iban: "BE00 0000 0000 0118" });
    const [row] = await rowOf([AURORE], bill);
    expect([row?.cents, row?.rateDate, row?.ownAmount]).toEqual([111111, "2026-11-10", { cents: 120000, currency: "USD" }]);
  });

  it("WAIT-2 a bill with no issue date counts at the rate of its due date", { timeout: TEST_TIMEOUT_MS }, async () => {
    const bill = seedBill(rig, { n: 902, entityId: AURORE, supplierId: supplierId(rig, "Papeterie Ouest"), cents: 120000, currency: "USD", iban: "BE00 0000 0000 0118" });
    rig.sql(`UPDATE bill SET issued_on = NULL, due_on = '2026-11-13' WHERE id = ${lit(bill)}`);
    const [row] = await rowOf([AURORE], bill);
    expect([row?.cents, row?.rateDate, row?.leftOut], "$1,200.00 at 1.25 on 13 Nov is €960.00").toEqual([96000, "2026-11-13", false]);
  });

  it("WAIT-3 a payment in francs waiting for its document counts at the rate of its date", { timeout: TEST_TIMEOUT_MS }, async () => {
    const mv = seedMovement(rig, { n: 903, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 10000, currency: "CHF", counterparty: "Papeterie Genève" });
    openItem(903, AURORE, mv);
    const [row] = await rowOf([AURORE], mv);
    expect([row?.kind, row?.cents, row?.ownAmount, row?.rateDate], "CHF 100.00 at 0.9312 on 12 Nov is €107.39").toEqual(["document", 10739, { cents: 10000, currency: "CHF" }, "2026-11-12"]);
  });

  it("WAIT-4 the holder of Lumen alone keeps her Lumen payment as a document row; a holder of both sees the paid-twice row", { timeout: TEST_TIMEOUT_MS }, async () => {
    const base = { cents: 41800, counterparty: "Imprimerie Wallonne", reference: "F-2026-311" };
    const aur = seedMovement(rig, { n: 904, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-03", ...base });
    const lum = seedMovement(rig, { n: 905, entityId: LUMEN, iban: LUMEN_IBAN, date: "2026-11-05", ...base });
    openItem(905, LUMEN, lum);
    await runCrossEntityDuplicates({ db, ports: rig.ports, log: () => undefined }, { today: DEMO_TODAY, now: `${DEMO_TODAY}T08:00:00+01:00` });
    const dup = rig.sql(`SELECT id FROM duplicate WHERE first_movement_id = ${lit(aur)} AND second_movement_id = ${lit(lum)}`)[0]?.[0];
    expect(dup, "the pair is stored").toMatch(/^dup_/);
    expect((await rowOf([LUMEN], lum, false)).map((r) => r.kind), "Sofia's scope: her own payment waits for its document").toEqual(["document"]);
    expect((await rowOf([AURORE, LUMEN], lum)).map((r) => r.kind), "both companies: the payment is in the paid-twice row, not a document row").toEqual([]);
    expect((await rowOf([AURORE, LUMEN], dup!)).map((r) => r.kind)).toEqual(["paid_twice"]);
  });
});
