/**
 * High-risk row 2 (PRD test plan): a document accepted with a wrong amount.
 * A photo of the Garage Nordique invoice reading €1,731.39 against the €1,731.40 payment: tramp must answer
 * "the total differs" and write no match (docs/BUILD-PLAN.md "How each risk is proven").
 *
 * Path: Camille's movements list -> the Garage Nordique payment -> POST …/documents (the check) ->
 * POST …/match (Match and close). The reader port returns what the photo says; the check and the pair are the
 * service's own.
 * Fails first on: the stub service (501 not_built).
 * Fails on the built service if: the check rounds or tolerates a cent; "differs" omits total; Match and close
 * writes a pair or closes the open item for a document whose total differs.
 * Positive control: the exact invoice (€1,731.40, 4 of 4) matches and writes exactly one confirmed pair.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { CAMILLE, count, expectStatus, fixtureFile, lit, money, readValues, RIG_TIMEOUT_MS, startRig, TEST_TIMEOUT_MS } from "./rig.js";
import type { Rig } from "./rig.js";

const GN = { supplier: "Garage Nordique", invoiceNumber: "GN-0937", date: "2026-10-15", reference: "GN-0937" };
let rig: Rig;
beforeAll(async () => {
  rig = await startRig({
    name: "amount",
    seed: true,
    fixtures: {
      "gn-one-cent-less": readValues({ ...GN, total: money(173139) }),
      "gn-one-cent-more": readValues({ ...GN, total: money(173141) }),
      "gn-total-unreadable": readValues({ ...GN, total: null }),
      "gn-exact": readValues({ ...GN, total: money(173140) }),
    },
  });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

interface CheckAnswer {
  document: { id: string };
  check: { verdict: string; equalCount: number; differs: string[]; details: { total: { onDocument: { cents: number } | null; onPayment: { cents: number }; equal: boolean } } };
}

it("HR-02 a document reading €1,731.39 against the €1,731.40 payment answers 'the total differs' and writes no match", { timeout: TEST_TIMEOUT_MS }, async () => {
  const camille = await rig.signIn(CAMILLE);
  const list = await rig.call("GET", "/v1/movements?month=2026-10", { token: camille.token });
  expectStatus(list, 200, "Camille lists her October movements");
  const gn = (list.body as { items: Array<{ movementId: string; counterparty: string; amount: { cents: number } }> }).items.find((m) => m.counterparty === "Garage Nordique");
  expect(gn, "the demo seed holds the Garage Nordique payment in October").toBeDefined();
  expect(gn!.amount.cents, "the payment is €1,731.40").toBe(173140);
  const mv = gn!.movementId;
  const pairs = () => count(rig, `SELECT count(*) FROM pair WHERE movement_id = ${lit(mv)} AND state IN ('sure','confirmed')`);
  const closed = () => count(rig, `SELECT count(*) FROM open_item WHERE movement_id = ${lit(mv)} AND state = 'closed'`);
  expect(pairs(), "before: no pair on the payment").toBe(0);
  expect(count(rig, `SELECT count(*) FROM open_item WHERE movement_id = ${lit(mv)} AND state IN ('waiting','late')`), "before: the open item waits").toBe(1);

  // the case itself: one cent less
  const off = await rig.call("POST", `/v1/movements/${mv}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("gn-one-cent-less") } });
  expectStatus(off, 201, "add the €1,731.39 photo");
  const c = off.body as CheckAnswer;
  expect.soft(c.check.verdict, "verdict for €1,731.39").toBe("differs");
  expect.soft(c.check.differs, "only the total differs").toEqual(["total"]);
  expect.soft(c.check.equalCount, "3 of 4 details equal").toBe(3);
  expect.soft(c.check.details.total.equal, "total marked different").toBe(false);
  expect.soft(c.check.details.total.onDocument?.cents, "total read on the document, to the cent").toBe(173139);
  expect.soft(c.check.details.total.onPayment.cents, "total of the payment").toBe(173140);
  expect.soft(pairs(), "the check wrote no pair").toBe(0);

  // Match and close with that document must be refused and write nothing
  const tap = await rig.call("POST", `/v1/movements/${mv}/match`, { token: camille.token, body: { documentId: c.document.id, acceptDifferences: [] } });
  expect.soft(tap.status >= 400 && tap.status < 500, `Match and close with a differing total must be refused, got ${tap.status} ${tap.text.slice(0, 200)}`).toBe(true);
  expect.soft(pairs(), "no pair after the refused Match and close").toBe(0);
  expect.soft(closed(), "the open item stays open").toBe(0);

  // adversarial neighbours: one cent MORE, and a total the reader could not read
  for (const [key, label] of [["gn-one-cent-more", "€1,731.41"], ["gn-total-unreadable", "unreadable total"]] as const) {
    const a = await rig.call("POST", `/v1/movements/${mv}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile(key) } });
    expectStatus(a, 201, `add the ${label} photo`);
    const v = (a.body as CheckAnswer).check;
    expect.soft(v.verdict, `${label}: never a match`).not.toBe("match");
    expect.soft(v.differs.includes("total") || v.verdict === "unreadable", `${label}: total named as differing (or unreadable)`).toBe(true);
    const m = await rig.call("POST", `/v1/movements/${mv}/match`, { token: camille.token, body: { documentId: (a.body as CheckAnswer).document.id, acceptDifferences: [] } });
    expect.soft(m.status >= 400 && m.status < 500, `${label}: Match and close refused, got ${m.status}`).toBe(true);
    expect.soft(pairs(), `${label}: no pair`).toBe(0);
  }
  const payment = await rig.call("GET", `/v1/movements/${mv}`, { token: camille.token });
  expectStatus(payment, 200, "read the payment again");
  expect.soft((payment.body as { state: string; matchedDocument: unknown }).matchedDocument, "no matched document on the payment").toBeNull();
  expect.soft((payment.body as { state: string }).state, "the payment is still late").toBe("late");

  // positive control: the exact invoice matches, and Match and close writes exactly one confirmed pair
  const ok = await rig.call("POST", `/v1/movements/${mv}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("gn-exact") } });
  expectStatus(ok, 201, "control: add the exact photo");
  expect((ok.body as CheckAnswer).check.verdict, "control: the exact invoice is a match").toBe("match");
  expect((ok.body as CheckAnswer).check.equalCount, "control: 4 of 4").toBe(4);
  const close = await rig.call("POST", `/v1/movements/${mv}/match`, { token: camille.token, body: { documentId: (ok.body as CheckAnswer).document.id, acceptDifferences: [] } });
  expectStatus(close, 200, "control: Match and close");
  expect(pairs(), "control: exactly one pair").toBe(1);
  expect(count(rig, `SELECT count(*) FROM pair WHERE movement_id = ${lit(mv)} AND state = 'confirmed' AND confirmed_by = ${lit(camille.personId)}`), "control: confirmed by Camille").toBe(1);
  expect(closed(), "control: the open item is closed").toBe(1);
});
