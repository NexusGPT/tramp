/**
 * HR-CASH-06, docs/spec/cash-forecast.md section 9, row "A group total leaks an entity outside scope":
 * "Group forecast for that Aurore-only role sums Aurore only; the total equals Aurore's €18,420.55." (The figure is
 * the seed's Aurore balance; the test compares with Aurore's own forecast total so it holds on any seed.)
 *
 * Red on the stubs: getCashForecast answers 501 not_built.
 * Positive control: Marc's group total differs from Aurore's alone.
 */
import { expect } from "vitest";
import { hr, SEED, signInMarc } from "../kit.js";
import { auroreCashReader, forecastTotal } from "./cash.js";

hr("HR-CASH-06", "cash-forecast.md", "A group total leaks an entity outside scope", ["createRole", "updatePerson", "getCashForecast"], async (rig) => {
  const marc = await signInMarc(rig);
  const aurore = await forecastTotal(rig, marc, SEED.aurore);
  const group = await forecastTotal(rig, marc, "group");
  expect(group, "control: the group total differs from Aurore's alone").not.toBe(aurore);
  const nadia = await auroreCashReader(rig, marc);
  expect(await forecastTotal(rig, nadia, "group"), "her group total is Aurore's").toBe(aurore);
});
