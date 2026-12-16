/**
 * HR-CASH-10, docs/spec/cash-forecast.md section 9, row "A bill counted twice":
 * "Delvaux with a handed payment order of €1,633.46 appears once in week lines, as `payment_order`, not as `bill`."
 *
 * Red on the stubs: getCashForecast answers 501 not_built.
 */
import { expect } from "vitest";
import { approveV1, call, done, hr, idsOf, objects, SEED, signInCamille, signInMarc } from "../kit.js";

hr("HR-CASH-10", "cash-forecast.md", "A bill counted twice", ["getCashForecast"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  done(await approveV1(rig, camille, SEED.bill.delvaux), "approveBill", "step 1");
  done(await approveV1(rig, marc, SEED.bill.delvaux), "approveBill", "step 2");
  const paid = await call(rig, marc, "createPaymentOrder", { params: { billId: SEED.bill.delvaux }, body: {} });
  done(paid, "createPaymentOrder", "Marc hands the €1,633.46 order to the bank app");
  const orderId = idsOf(paid.body, "prefix:po")[0]!;
  const forecast = await call(rig, marc, "getCashForecast", { query: { scope: SEED.aurore } });
  done(forecast, "getCashForecast", "Aurore's forecast");
  const lines = objects(forecast.body, (o) => typeof (o.sourceType ?? o.source ?? o.kind) === "string" && (JSON.stringify(o).includes(SEED.bill.delvaux) || JSON.stringify(o).includes(orderId)));
  expect(lines.map((o) => o.sourceType ?? o.source ?? o.kind), "once, as payment_order").toEqual(["payment_order"]);
});
