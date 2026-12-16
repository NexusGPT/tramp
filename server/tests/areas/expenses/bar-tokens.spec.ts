import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { money, readValues } from "../../high-risk/rig.js";
import { DB, fixtureFile, startExpensesRig } from "./expenses-rig.js";
import type { Answer, ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Bar promise 4 (plan-v2/batch-c-brief.md): a forged, expired, replayed or another person's token or link is refused.
 * This part's links: the notice link of an expense (a screen link, opened with the reader's own session) and the
 * receipts ZIP (a signed file link, EXP_RECEIPT_LINK_MINUTES). Its tokens: the developer routes.
 */
const T = 240_000;
let x: ExpRig;
let lucas: SignedIn;
let sophie: SignedIn;
const code = (a: Answer) => `${a.status} ${(a.body as { error?: { code?: string } } | null)?.error?.code ?? ""}`;

describe.skipIf(!DB)("bar 4: tokens and links", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expbartokens", { fixtures: { "zip-receipt": readValues({ supplier: "Papeterie", total: money(1200), date: "2026-11-10" }) } });
    lucas = await x.person("Lucas Token", "member", [x.aurore]);
    sophie = await x.person("Sophie Token", "member", [x.aurore]);
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  it("another person's notice link opens nothing; its owner opens it", { timeout: T }, async () => {
    x.card(40, { entityId: x.aurore, last4: "4040", holder: sophie.personId });
    x.movement(40, { entityId: x.aurore, date: "2026-11-16", cents: 2300, counterparty: "Verdalia", reference: "card 4040" });
    await x.jobs("2026-11-17");
    const link = x.one(`SELECT link_path FROM notice WHERE recipient_person_id = '${sophie.personId}' AND kind LIKE 'expense%'`);
    expect(link, "Sophie got her notice").toMatch(/^\/expenses\/exp_/);
    expect(code(await x.call(lucas, "GET", `/v1${link}`)), "Lucas holding Sophie's link").toBe("404 not_found");
    expect(code(await x.call(sophie, "GET", `/v1${link}`)), "control: Sophie opens it").toBe("200 ");
  });

  it("the receipts ZIP link lives 60 minutes, and a changed signature opens nothing", { timeout: T }, async () => {
    const id = x.expense(41, { movementId: x.movement(41, { entityId: x.aurore, date: "2026-11-10", cents: 1200, counterparty: "Papeterie" }), spender: lucas.personId });
    await x.ok(lucas, "POST", `/v1/expenses/${id}/receipts`, { file: fixtureFile("zip-receipt") }, 201);
    const zip = await x.ok<{ link: { url: string } }>(lucas, "POST", "/v1/expenses/receipts/zip", { mine: "true" });
    const url = new URL(zip.link.url, "http://tramp.local");
    const life = Number(url.searchParams.get("e")) - Date.now() / 1000;
    expect(life, "the link expires 60 minutes after it is made").toBeGreaterThan(3600 - 120);
    expect(life).toBeLessThanOrEqual(3600 + 5);
    expect((await x.rig.app.inject({ method: "GET", url: `${url.pathname}${url.search}` })).statusCode, "control: the link as given opens").toBe(200);
    url.searchParams.set("s", "0".repeat(64));
    const forged = await x.rig.app.inject({ method: "GET", url: `${url.pathname}${url.search}` });
    expect(forged.statusCode, "the files part refuses a changed signature (its guard, a control here)").toBe(403);
  });

  it("a bearer value no authenticator proves opens no developer route", { timeout: T }, async () => {
    for (const path of ["/dev/v1/expenses", "/dev/v1/receipts", "/dev/v1/receipt-opt-outs"]) {
      const a = await x.rig.app.inject({ method: "GET", url: path, headers: { authorization: "Bearer forged-value-0123456789" } });
      expect(`${path} ${a.statusCode} ${(JSON.parse(a.body) as { error?: { code?: string } }).error?.code}`).toBe(`${path} 401 signed_out`);
    }
    const none = await x.rig.app.inject({ method: "GET", url: "/dev/v1/expenses" });
    expect(none.statusCode, "no token at all").toBe(401);
  });
});
