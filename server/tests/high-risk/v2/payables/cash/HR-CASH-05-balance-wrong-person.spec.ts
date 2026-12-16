/**
 * HR-CASH-05, docs/spec/cash-forecast.md section 9, row "A balance shown to the wrong person":
 * "A person whose custom role reads cash for Aurore only calls `GET /v1/cash/accounts`: Lumen 5530 and Cobalt 7781
 * are absent; `GET /v1/cash/accounts/cac_lumen5530/balances` answers `not_found`, not `not_allowed`."
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 * Positive control: Marc sees Lumen 5530; the reader sees Aurore 2204.
 */
import { expect } from "vitest";
import { call, done, hr, refused, signInMarc } from "../kit.js";
import { auroreCashReader, cashAccount } from "./cash.js";

hr("HR-CASH-05", "cash-forecast.md", "A balance shown to the wrong person", ["listCashAccounts", "createRole", "updatePerson", "listBalanceHistory"], async (rig) => {
  const marc = await signInMarc(rig);
  const lumen = await cashAccount(rig, marc, "5530");
  const nadia = await auroreCashReader(rig, marc);
  const list = await call(rig, nadia, "listCashAccounts");
  done(list, "listCashAccounts", "Nadia lists the cash accounts");
  expect(list.text, "control: she sees Aurore 2204").toContain("2204");
  for (const leak of ["5530", "7781", lumen]) expect(list.text, `absent: ${leak}`).not.toContain(leak);
  refused(await call(rig, nadia, "listBalanceHistory", { params: { cashAccountId: lumen }, query: { from: "2026-11-01", to: "2026-11-17" } }), "not_found", "Nadia reads Lumen 5530's balances");
});
