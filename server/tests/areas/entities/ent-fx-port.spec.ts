// The `fx` area port other parts convert with (svc-bills-intake converts a bill at the ECB rate of its date): it gives
// the stored rates of the date and the 7 days before, never a later one, and the contract's convertMoney picks the
// one on or before the date. On the served service's registration, with the demo seed of 17 Nov 2026.
import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { areaPort } from "../../../src/ports/v2/index.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";
import { seedFxRate } from "./rates.js";

let rig: Rig;
beforeAll(async () => {
  rig = await startRig({ name: "entfx", seed: true }); // loads v2-entities.ts, which registers the fx port
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
});

describe("the fx area port", () => {
  it("FX-PORT-1 a CHF amount of Sunday 15 Nov converts at the rate of Friday 13 Nov through the port; 12 days later there is none", { timeout: TEST_TIMEOUT_MS }, async () => {
    const friday = seedFxRate(rig, 41, "CHF", "2026-11-13", 931_200);
    seedFxRate(rig, 42, "CHF", "2026-11-18", 940_000); // after the date: never given for 15 Nov
    const rows = await areaPort("fx").ratesAround({ currencies: ["CHF", "EUR"], date: "2026-11-15" });
    expect(rows.every((r) => r.rateDate <= "2026-11-15" && r.rateDate >= "2026-11-08"), "the date and the 7 days before only").toBe(true);
    expect(rows.map((r) => r.id)).toContain(friday);
    const c = V2.convertMoney({ cents: 10000, currency: "CHF" }, "EUR", "2026-11-15", rows);
    expect([c.money, c.rateIds, c.rateDate]).toEqual([{ cents: 10739, currency: "EUR" }, [friday], "2026-11-13"]);
    const late = await areaPort("fx").ratesAround({ currencies: ["CHF"], date: "2026-11-30" });
    expect(() => V2.convertMoney({ cents: 10000, currency: "CHF" }, "EUR", "2026-11-30", late), "beyond the look-back: refused, never a guess").toThrow(/no ECB rate/);
  });
});
