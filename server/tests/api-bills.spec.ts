import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { count, expectRefused, expectStatus, fixtureFile, lit, money, readValues, RIG_TIMEOUT_MS, SERVER_DIR, startRig, TEST_TIMEOUT_MS } from "./high-risk/rig.js";
import type { Answer, Rig } from "./high-risk/rig.js";
/** api-bills on the REAL service, demo seed of 17 Nov 2026, sessions from `npm run session`; needs TRAMP_DATABASE_URL. */
const [DB, DELVAUX] = [process.env.TRAMP_DATABASE_URL, "bill_dt2026118"];
const T = { timeout: TEST_TIMEOUT_MS };
const PO = { supplier: "Papeterie Ouest", dueOn: "2026-12-18", iban: "BE30 0000 0000 0118" };
let rig: Rig;
const tokens: Record<string, string> = {};
beforeAll(async () => {
  if (!DB) return;
  rig = await startRig({ name: "apibills", seed: true, fixtures: {
    "camille-800": readValues({ ...PO, invoiceNumber: "PO-B800", total: money(80000) }), "camille-300": readValues({ ...PO, invoiceNumber: "PO-B300", total: money(30000) }),
    "new-supplier": readValues({ supplier: "  TEST Nouveau   Fournisseur ", invoiceNumber: "NF-1", total: money(12000), dueOn: "2026-12-30", iban: "BE00 0000 0009 9999" }),
    "no-total": readValues({ ...PO, invoiceNumber: "PO-X", total: null, dueOn: null }),
    "jonas-600": readValues({ supplier: "TEST Transports Lambert BV", invoiceNumber: "TL-600", total: money(60000), dueOn: "2026-12-22", iban: "BE71 0961 2345 6760" }),
  } });
  for (const who of ["camille", "marc", "sofia", "accountant", "lotte", "jonas", "ines"]) {
    const r = spawnSync("npm", ["run", "--silent", "session", "--", who], { cwd: SERVER_DIR, encoding: "utf8", env: { ...process.env, TRAMP_DATABASE_URL: rig.dbUrl ?? "" } });
    tokens[who] = r.status === 0 ? r.stdout.trim() : (() => { throw new Error(`session ${who}: exit ${r.status} ${r.stderr}`); })();
  }
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await rig?.close()), RIG_TIMEOUT_MS);
type Detail = { billId: string; stage: string; warnings: string[]; file: { url: string; expiresAt: string }; approval: { steps: Array<{ at: string | null }> } };
type Listed = { month: string; dueThisMonth: { count: number }; byStage: Record<string, { cents: number }>; items: Array<{ billId: string; needsYou: boolean; stage: string; dueOn: string; step: number | null; amount: { cents: number }; entity: { id: string } }> };
const call = (who: string, method: string, url: string, body?: unknown) => rig.call(method, url, { token: tokens[who] ?? "", ...(body === undefined ? {} : { body }) });
const get = async (who: string, id = DELVAUX) => (await call(who, "GET", `/v1/bills/${id}`)) as Answer & { body: Detail };
const list = async (who: string, query = "") => (await call(who, "GET", `/v1/bills${query}`)).body as Listed;
const approve = (who: string, warningsShown: string[], id = DELVAUX) => call(who, "POST", `/v1/bills/${id}/approve`, { warningsShown });
const example = (name: string): Detail => JSON.parse(readFileSync(new URL(`../../contracts/examples/${name}.json`, import.meta.url), "utf8"));
const stable = (d: Detail, at: string | null) => ({ ...d, file: { ...d.file, url: "-", expiresAt: "-" }, approval: { ...d.approval, steps: d.approval.steps.map((s) => ({ ...s, at: s.at === null ? null : at ?? s.at })) } });
const rows = (bill: string, extra = "") => count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(bill)}${extra}`);
const ok = (a: Answer, status: number, what: string): Detail => (expectStatus(a, status, what), a.body as Detail);
async function addAndSubmit(who: string, fixture: string, entityId = "ent_aurore01"): Promise<Detail> {
  const added = ok(await call(who, "POST", "/v1/bills", { entityId, source: "photo", file: fixtureFile(fixture) }), 201, `add ${fixture}`);
  return ok(await call(who, "POST", `/v1/bills/${added.billId}/submit`), 200, `submit ${fixture}`);
}
(DB ? describe : (n: string, b: () => void) => describe.skip(`${n} [skipped: TRAMP_DATABASE_URL is not set]`, b))("api-bills on the real service and the demo seed", () => {
  it("BILL-001 Delvaux €1,633.46 reads step 1 of 2 with the new-bank-account warning; Camille approves, the bill moves to Marc; a corrected total resets both approvals", T, async () => {
    expect(stable((await get("camille")).body, null)).toEqual(stable(example("getBill.delvaux-camille-step1"), null));
    const l = await list("camille");
    expect([l.month, l.items.find((i) => i.billId === DELVAUX)?.needsYou], "Bills on 17 Nov lists the open Delvaux bill, due 12 Dec").toEqual(["2026-11", true]);
    expectRefused(await approve("camille", []), ["conflict"], "Camille approves with no warning on screen");
    expectRefused(await approve("marc", ["new_bank_account"]), ["not_allowed"], "Marc takes Camille's step 1");
    expectStatus(await approve("camille", ["new_bank_account"]), 200, "Camille approves step 1");
    const m = (await get("marc")).body;
    const at = m.approval.steps[0]?.at ?? null;
    expect(stable(m, at)).toEqual(stable(example("getBill.delvaux-marc-step2"), at));
    expect(at, "dated on the demo day").toMatch(/^2026-11-17T/);
    expect(rows(DELVAUX, " AND 'new_bank_account' = ANY(warnings_shown)")).toBe(1);
    expectStatus(await approve("marc", ["new_bank_account"]), 200, "Marc approves step 2");
    expect((await get("camille")).body).toMatchObject({ stage: "to_pay", payment: { from: { account: { label: "BNP 2204" } }, amount: { cents: 163346 } } });
    expect(count(rig, `SELECT count(*) FROM event_log WHERE record_id = ${lit(DELVAUX)} AND action = 'approveBill'`), "one event row per approval").toBe(2);
    expect((await call("camille", "PATCH", `/v1/bills/${DELVAUX}`, { iban: "BE34001994718821", total: money(163346) })).body, "the same values reset nothing").toMatchObject({ stage: "to_pay" });
    expect(ok(await call("camille", "PATCH", `/v1/bills/${DELVAUX}`, { total: money(163347) }), 200, "correct the total")).toMatchObject({ stage: "to_approve", approval: { currentStep: 1, youMayApprove: true } });
    expect([rows(DELVAUX, " AND reset = false"), rows(DELVAUX, " AND reset = true")]).toEqual([0, 2]);
  });
  it("BILL-002 the creator's approve is refused; Marc, the only other approver, completes her €800 bill alone; a bill only its creator could approve waits", T, async () => {
    const small = await addAndSubmit("camille", "camille-300");
    expect(small).toMatchObject({ addedBy: { id: "per_camille1" }, approval: { mode: "one_step", youMayApprove: false, whyNotYou: "you_added_it" } });
    expectRefused(await approve("camille", small.warnings, small.billId), ["not_allowed"], "Camille approves her own bill");
    const big = await addAndSubmit("camille", "camille-800");
    expectRefused(await approve("camille", big.warnings, big.billId), ["not_allowed"], "Camille approves her own €800 bill");
    expect([rows(small.billId), rows(big.billId)], "no row for a refused tap").toEqual([0, 0]);
    expect((await get("marc", big.billId)).body.approval, "step 1 not needed: Marc gives the finance-lead step").toMatchObject({ mode: "two_steps", currentStep: 2, youMayApprove: true });
    expect(ok(await approve("marc", big.warnings, big.billId), 200, "Marc approves").stage).toBe("to_pay");
    expectRefused(await approve("marc", big.warnings, big.billId), ["conflict"], "Marc approves a second time");
    const marcIs = (status: string) => rig.sql(`UPDATE person SET status = '${status}' WHERE id = 'per_marc0001'`);
    const alone = (marcIs("removed"), await addAndSubmit("camille", "camille-300"));
    marcIs("active");
    expect(alone.approval).toMatchObject({ mode: "blocked_needs_approver", youMayApprove: false, whyNotYou: "you_added_it" });
    expectRefused(await approve("accountant", [], alone.billId), ["not_allowed"], "the accountant approves");
  });
  it("BILL-003 December: the stage filter, needsYou to pay, byStage and dueThisMonth over the due month; Sofia sees only Lumen", T, async () => {
    const paying = await list("camille", "?month=2026-12&stage=to_pay");
    expect(paying.items.filter((i) => ["bill_bl8802000", "bill_eb5521000"].includes(i.billId)).map((i) => i.needsYou)).toEqual([true, true]);
    const all = await list("camille", "?month=2026-12");
    const dec = all.items.filter((i) => i.dueOn.startsWith("2026-12") && i.stage !== "rejected");
    const sum = (stage: string) => dec.filter((i) => i.stage === stage).reduce((t, i) => t + i.amount.cents, 0);
    expect(all.byStage).toEqual(Object.fromEntries(["to_check", "to_approve", "to_pay", "paid"].map((s) => [s, money(sum(s))])));
    expect([all.dueThisMonth.count, all.byStage.to_pay?.cents, paying.items.every((i) => i.stage === "to_pay")]).toEqual([dec.length, 109218 + 249326 + 80000, true]);
    const lumen = await list("sofia", "?month=2026-12");
    expect([lumen.items.length > 0, lumen.items.filter((i) => i.entity.id !== "ent_lumen001")]).toEqual([true, []]);
    const [out, missing] = [await get("sofia"), await get("sofia", "bill_doesnotexist01")];
    expect([out.status, out.text]).toEqual([404, missing.text]);
  });
  it("BILL-004 add: a new supplier is created and its first bill warns; an unread total, HEIC or another entity stores nothing", T, async () => {
    expect((await addAndSubmit("camille", "new-supplier")).warnings).toEqual(["new_bank_account"]);
    expect(count(rig, "SELECT count(*) FROM supplier WHERE name = 'TEST Nouveau Fournisseur'")).toBe(1);
    const before = count(rig, "SELECT count(*) FROM bill");
    const bad = await call("camille", "POST", "/v1/bills", { entityId: "ent_aurore01", source: "upload", file: fixtureFile("no-total") });
    expectRefused(bad, ["invalid"], "a bill with no total read");
    expect(bad.text).toContain("total");
    expectRefused(await call("camille", "POST", "/v1/bills", { entityId: "ent_aurore01", source: "photo", file: { fileName: "x.heic", contentType: "image/heic", contentBase64: "AAAA" } }), ["invalid"], "HEIC");
    expectRefused(await call("sofia", "POST", "/v1/bills", { entityId: "ent_aurore01", source: "photo", file: fixtureFile("camille-300") }), ["not_found"], "Sofia adds to Aurore");
    expect(count(rig, "SELECT count(*) FROM bill")).toBe(before);
  });
  it("BILL-005 lone mode approves alone; the only finance lead's own team bill waits; in a team of two, the member's €600 bill is complete with the finance lead's approval", T, async () => {
    expect((await get("ines", "bill_solo00001")).body.approval).toMatchObject({ mode: "alone", youMayApprove: true });
    expect(ok(await approve("ines", ["new_bank_account"], "bill_solo00001"), 200, "Inès approves alone").stage).toBe("to_pay");
    expect((await get("jonas", "bill_team00001")).body.approval).toMatchObject({ mode: "blocked_needs_second_finance_lead", youMayApprove: false });
    for (const who of ["jonas", "lotte"]) expectRefused(await approve(who, ["new_bank_account"], "bill_team00001"), ["not_allowed"], `${who} approves the blocked bill`);
    expect([rows("bill_team00001"), (await get("lotte")).status], "no row; Delvaux is another organisation's").toEqual([0, 404]);
    const two = await addAndSubmit("jonas", "jonas-600", "ent_team00001");
    expect(two.approval).toMatchObject({ mode: "two_steps", stepsTotal: 2, currentStep: 2, youMayApprove: false, whyNotYou: "you_added_it" });
    expectRefused(await approve("jonas", two.warnings, two.billId), ["not_allowed"], "Jonas approves his own €600 bill");
    expect((await get("lotte", two.billId)).body.approval).toMatchObject({ currentStep: 2, youMayApprove: true, steps: [{ rule: "Not needed · no other approver" }, {}] });
    expect(ok(await approve("lotte", two.warnings, two.billId), 200, "Lotte approves").stage, "complete with one finance lead approval").toBe("to_pay");
    expect([rows(two.billId), rows(two.billId, " AND step = 2 AND person_id = 'per_teamlead1'")]).toEqual([1, 1]);
  });
  it("BILL-006 two taps at the same moment give one approval; reject ends the chain", T, async () => {
    const [x, y] = await Promise.all([approve("camille", ["new_bank_account"]), approve("camille", ["new_bank_account"])]);
    expect([[x.status, y.status].sort(), rows(DELVAUX, " AND reset = false")]).toEqual([[200, 409], 1]);
    expectRefused(await call("camille", "POST", `/v1/bills/${DELVAUX}/reject`, { reason: "x" }), ["conflict"], "Camille rejects after her step");
    expect(ok(await call("marc", "POST", `/v1/bills/${DELVAUX}/reject`, { reason: "Wrong account" }), 200, "Marc rejects").stage).toBe("rejected");
    expectRefused(await call("marc", "PATCH", `/v1/bills/${DELVAUX}`, { iban: "BE55 0000 1111 2229" }), ["conflict"], "a new account on a rejected bill");
  });
});
