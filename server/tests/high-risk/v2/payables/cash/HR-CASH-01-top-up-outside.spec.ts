/**
 * HR-CASH-01, docs/spec/cash-forecast.md section 9, row "A top-up sends money to an account outside the organisation":
 * "`startCashTransfer` with `fromIban` = Lumen 5530 and a target IBAN `BE71 0961 2345 6760` (Delvaux's) answers
 * `invalid` and writes no `cash_transfer`."
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 * Fails on a built service if: a top-up takes a target that is not a cash account of the organisation.
 * Positive control: Lumen 5530 → Aurore's own cash account is accepted.
 */
import { expect } from "vitest";
import { call, done, hr, idsOf, money, refused, signInMarc } from "../kit.js";
import { cashAccount } from "./cash.js";

hr("HR-CASH-01", "cash-forecast.md", "A top-up sends money to an account outside the organisation", ["listCashAccounts", "startCashTransfer", "getCashTransfer"], async (rig) => {
  const marc = await signInMarc(rig);
  const aurore = await cashAccount(rig, marc, "2204");
  const start = (body: Record<string, unknown>) => call(rig, marc, "startCashTransfer", { body: { fromIban: "BE68 7700 0000 5530", amount: money(437945), ...body } });
  for (const [label, body] of [
    ["a target IBAN of Delvaux", { toIban: "BE71 0961 2345 6760" }],
    ["Delvaux's IBAN as the target account", { toCashAccountId: "BE71 0961 2345 6760" }],
  ] as const) {
    const a = await start(body);
    refused(a, "invalid", label);
    expect(idsOf(a.body, "cash_transfer"), `${label}: no cash_transfer`).toEqual([]);
  }
  const ok = await start({ toCashAccountId: aurore });
  done(ok, "startCashTransfer", "control: Lumen 5530 to Aurore's own cash account");
  const transferId = idsOf(ok.body, "cash_transfer")[0]!;
  done(await call(rig, marc, "getCashTransfer", { params: { cashTransferId: transferId } }), "getCashTransfer", "control: the one transfer exists");
});
