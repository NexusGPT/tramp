/** Shared steps of the CASH tests (cash-forecast.md section 6; security-roles.md for the custom role). */
import { expect } from "vitest";
import { call, done, idsOf, money, objects, person, SEED } from "../kit.js";
import type { Rig, SignedIn } from "../kit.js";

/** The cash account of a bank account, found by the last four digits of its IBAN (prefix `cac_`, cash-forecast.md). */
export async function cashAccount(rig: Rig, who: SignedIn, last4: string): Promise<string> {
  const list = await call(rig, who, "listCashAccounts");
  done(list, "listCashAccounts", "list the cash accounts");
  const row = objects(list.body, (o) => JSON.stringify(o).includes(last4) && idsOf(o, "prefix:cac").length > 0).pop();
  expect(row, `a cash account ends in ${last4}`).toBeDefined();
  return idsOf(row, "prefix:cac")[0]!;
}

/** A person whose custom role reads cash for Aurore only (security-roles.md createRole, then updatePerson). */
export async function auroreCashReader(rig: Rig, lead: SignedIn): Promise<SignedIn> {
  const nadia = await person(rig, lead, "Nadia Cash", "member", [SEED.aurore]);
  const role = await call(rig, lead, "createRole", { body: { name: "Cash reader", description: "Reads cash", base: "member", actions: ["read", "read_cash"] } });
  done(role, "createRole", "Marc makes a role that reads cash");
  const roleId = String(objects(role.body, (o) => typeof o.id === "string")[0]?.id ?? "");
  done(await call(rig, lead, "updatePerson", { params: { personId: nadia.personId }, body: { roleId } }), "updatePerson", "Nadia takes the role, Aurore only");
  return rig.signIn(nadia.me.person.email);
}

/** A Lumen → Aurore top-up of €4,379.45 (cash-forecast.md startCashTransfer: fromIban, toCashAccountId, amount). */
export async function topUp(rig: Rig, who: SignedIn, toCashAccountId: string): Promise<string> {
  const a = await call(rig, who, "startCashTransfer", { body: { fromIban: "BE68 7700 0000 5530", toCashAccountId, amount: money(437945), reference: "Top-up Aurore" } });
  done(a, "startCashTransfer", "start a €4,379.45 top-up from Lumen 5530");
  return idsOf(a.body, "cash_transfer")[0] ?? "";
}

/** The forecast's total cents for a scope ("group" or an entity id), read from the first `total` money object. */
export async function forecastTotal(rig: Rig, who: SignedIn, scope: string): Promise<number> {
  const f = await call(rig, who, "getCashForecast", { query: { scope } });
  done(f, "getCashForecast", `the ${scope} forecast`);
  const total = objects(f.body, (o) => o.total !== undefined && typeof (o.total as { cents?: unknown })?.cents === "number")[0]?.total as { cents: number } | undefined;
  expect(total, `the ${scope} forecast carries a total`).toBeDefined();
  return total!.cents;
}
