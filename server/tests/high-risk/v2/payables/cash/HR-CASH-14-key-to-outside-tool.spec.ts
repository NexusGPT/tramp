/**
 * HR-CASH-14, docs/spec/cash-forecast.md section 9, row "A key or a client's name leaks to an outside tool":
 * "`listCashAccounts` answers hold no bank token, no `nexus_credential_id`; CASH-20 needs a session or developer key
 * of a person, never an open route."
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 */
import { expect } from "vitest";
import { call, done, hr, objects, refused, signInMarc } from "../kit.js";

hr("HR-CASH-14", "cash-forecast.md", "A key or a client's name leaks to an outside tool", ["listCashAccounts"], async (rig) => {
  const marc = await signInMarc(rig);
  const list = await call(rig, marc, "listCashAccounts");
  done(list, "listCashAccounts", "Marc lists the cash accounts");
  expect(list.text, "control: the accounts are listed").toContain("2204");
  expect(objects(list.body, (o) => Object.keys(o).some((k) => /credential|token|secret|apiKey/i.test(k))).length, "no credential, token or secret field").toBe(0);
  expect(list.text, "no nexus_credential_id").not.toMatch(/nexus_?credential/i);
  refused(await call(rig, null, "listCashAccounts"), "signed_out", "the same request with no session");
});
