// docs/CORE-SEAMS-V2.md "A foreign bill on version 1 screens", for the waiting summary this part holds
// (summarise-entity.ts): euro sums take a foreign bill at its converted value (ECB rate of the bill's date, the last
// on or before it); a bill with no rate is left out of euro sums, and the summary says so. Demo seed, scratch database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase } from "../../../src/core/index.js";
import { waitingRows } from "../../../src/usecases/summarise-entity.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";
import { AURORE, expectStatus, people, seedBill, supplierId } from "../../high-risk/v2/books/kit.js";
import { seedFxRate } from "./rates.js";

let rig: Rig;
beforeAll(async () => {
  rig = await startRig({ name: "entfbill", seed: true });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
});
interface Waiting { count: number; total: { cents: number; currency: string }; leftOutCount?: number }

describe("a foreign bill in the waiting summary", () => {
  it("FBILL-1 a $1,200.00 bill counts €1,111.11 in the euro total; a bill with no rate is counted but left out of it, and said", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { marc } = await people(rig);
    const summary = async (): Promise<Waiting> => {
      const a = await rig.call("GET", `/v1/entities/${AURORE}/summary?month=2026-11`, { token: marc.token });
      expectStatus(a, 200, "Aurore's summary");
      return (a.body as { waiting: Waiting }).waiting;
    };
    const before = await summary();
    seedFxRate(rig, 81, "USD", "2026-11-10", 1_080_000);
    const sup = supplierId(rig, "Papeterie Ouest");
    seedBill(rig, { n: 801, entityId: AURORE, supplierId: sup, cents: 120000, currency: "USD", iban: "BE00 0000 0000 0118" });
    seedBill(rig, { n: 802, entityId: AURORE, supplierId: sup, cents: 50000, currency: "ISK", iban: "BE00 0000 0000 0118" }); // no ISK rate
    const after = await summary();
    expect(after.count - before.count, "both bills wait").toBe(2);
    expect(after.total.currency).toBe("EUR");
    expect(after.total.cents - before.total.cents, "$1,200.00 at 1.08 on 10 Nov is €1,111.11; the ISK bill adds nothing").toBe(111111);
    expect((after.leftOutCount ?? 0) - (before.leftOutCount ?? 0), "the summary says one bill is left out of the euro total").toBe(1);
    const db = openDatabase(rig.env, (m, e) => console.error(m, e.message));
    if (db === null) throw new Error("no scratch database");
    try {
      const rows = (await waitingRows(db, [AURORE], true, "2026-11-17")).filter((r) => r.ownAmount !== null);
      const byCurrency = Object.fromEntries(rows.map((r) => [r.ownAmount?.currency, { cents: r.cents, rateDate: r.rateDate, leftOut: r.leftOut }]));
      expect(byCurrency, "the rows list-todo reads: euro cents, own amount, rate date").toEqual({
        USD: { cents: 111111, rateDate: "2026-11-10", leftOut: false },
        ISK: { cents: 0, rateDate: null, leftOut: true },
      });
    } finally {
      await db.close?.();
    }
  });
});
