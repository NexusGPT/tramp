// The version 1 files this part now holds (grants of c261fab1, 75afe27b, f20cef56): the document check of a read
// total in another currency, the duplicates list and decision across two entities, and the To do rows of documents
// the buyer-routing job moved. On the served service with the demo seed of 17 Nov 2026 (scratch database).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROUTED_DOCUMENT_KIND } from "../../../src/areas/entities/todo.js";
import { runBuyerRouting } from "../../../src/areas/entities/jobs/buyer-routing.js";
import { runCrossEntityDuplicates } from "../../../src/areas/entities/jobs/cross-entity-duplicates.js";
import { loadSession, openDatabase } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import { todoProviders } from "../../../src/ports/v2/index.js";
import { DEMO_TODAY, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, fixtureFile, readValues, startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";
import { AURORE, AURORE_IBAN, COBALT, COBALT_IBAN, LUMEN, LUMEN_IBAN, PER, expectStatus, lit, people, seedMovement, seedStore } from "../../high-risk/v2/books/kit.js";

let rig: Rig;
let db: CoreDatabase;
const usd = (cents: number) => ({ cents, currency: "USD" as const });
beforeAll(async () => {
  const figma = { supplier: "Figma Inc.", date: "2026-11-12", reference: "FIG-2026-118", invoiceNumber: "FIG-2026-118" };
  // the contract's ReadValues takes a USD read total since f20cef56; the helper's type predates it
  rig = await startRig({
    name: "entseams", seed: true,
    fixtures: {
      "seam-usd": readValues({ ...figma, total: usd(24000) }),
      // a dollar invoice whose VAT is read in dollars too (the read VAT takes ReadMoney like the total)
      "seam-usd-vat": readValues({ ...figma, total: usd(24000), vat: usd(4165) }),
    },
  });
  const opened = openDatabase(rig.env, (m, e) => console.error(m, e.message));
  if (opened === null) throw new Error("the checks need the scratch database (TRAMP_DATABASE_URL)");
  db = opened;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close?.();
  await rig?.close();
});
const ctx = () => ({ db, ports: rig.ports, log: () => undefined });
const at = (time: string) => ({ today: DEMO_TODAY, now: `${DEMO_TODAY}T${time}:00+01:00` });
interface Check { check: { verdict: string; differs: string[]; details: { total: { onDocument: unknown; equal: boolean } } } }

describe("version 1 seams of svc-entities", () => {
  it("SEAM-DOC-1 a $240.00 invoice: differs on a €222.38 payment with no original; equal with an original of $240.00", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { camille } = await people(rig);
    const plain = seedMovement(rig, { n: 901, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 22238, counterparty: "Figma Inc.", reference: "FIG-2026-118" });
    const withOriginal = seedMovement(rig, { n: 902, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 22238, counterparty: "Figma Inc.", reference: "FIG-2026-118" });
    rig.sql(`UPDATE movement SET original_amount_cents = 24000, original_amount_currency = 'USD' WHERE id = ${lit(withOriginal)}`);
    const a = await rig.call("POST", `/v1/movements/${plain}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("seam-usd") } });
    expectStatus(a, 201, "the dollar invoice is read and checked (addDocument answers 201, contracts/src/routes.ts)");
    const ca = (a.body as Check).check;
    expect([ca.verdict, ca.differs, ca.details.total.onDocument], "converted, never equal").toEqual(["differs", ["total"], usd(24000)]);
    const b = await rig.call("POST", `/v1/movements/${withOriginal}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("seam-usd") } });
    expectStatus(b, 201, "the same invoice against a payment whose bank original is $240.00");
    expect((b.body as Check).check.verdict, "the original amount, same currency, exact").toBe("match");
  });

  it("SEAM-DOC-2 a $240.00 invoice with $41.65 VAT read is added (201) and checked, never a 500", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { camille } = await people(rig);
    const mv = seedMovement(rig, { n: 903, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 22238, counterparty: "Figma Inc.", reference: "FIG-2026-118" });
    const added = await rig.call("POST", `/v1/movements/${mv}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("seam-usd-vat") } });
    expectStatus(added, 201, "the dollar invoice with dollar VAT is read and checked");
    const c = (added.body as Check).check;
    expect([c.verdict, c.differs, c.details.total.onDocument], "converted, never equal").toEqual(["differs", ["total"], usd(24000)]);
    const docId = (added.body as { document: { id: string } }).document.id;
    expect(rig.sql(`SELECT read->'vat'->>'currency', read->'vat'->>'cents' FROM document WHERE id = ${lit(docId)}`), "the VAT is stored in its own currency").toEqual([["USD", "4165"]]);
    const again = await rig.call("GET", `/v1/movements/${mv}/documents/${docId}`, { token: camille.token });
    expectStatus(again, 200, "the stored read parses again");
  });

  it("SEAM-DUP-1 a duplicate across Lumen and Cobalt is listed naming both, only to whoever holds both, and decided by them", { timeout: TEST_TIMEOUT_MS }, async () => {
    const base = { cents: 41800, counterparty: "Imprimerie Wallonne", reference: "F-2026-311" };
    const lum = seedMovement(rig, { n: 911, entityId: LUMEN, iban: LUMEN_IBAN, date: "2026-11-03", ...base });
    const cob = seedMovement(rig, { n: 912, entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-05", ...base });
    await runCrossEntityDuplicates(ctx(), at("08:00"));
    const dup = rig.sql(`SELECT id FROM duplicate WHERE first_movement_id = ${lit(lum)} AND second_movement_id = ${lit(cob)}`)[0]?.[0];
    expect(dup, "the job stored the pair").toMatch(/^dup_/);
    const { marc, sofia } = await people(rig);
    const all = await rig.call("GET", "/v1/duplicates", { token: marc.token });
    expectStatus(all, 200, "Marc lists paid twice");
    const row = (all.body as { items: Array<{ id: string; entity: { id: string }; payments: Array<{ movementId: string; accountLabel: string }> }> }).items.find((i) => i.id === dup);
    expect(row?.payments.map((p) => p.movementId)).toEqual([lum, cob]);
    expect(row?.payments.map((p) => p.accountLabel.split(" · ")[0]), "each payment names its own entity").toEqual(["Centre Lumen", "Centre Cobalt"]);
    const hers = await rig.call("GET", "/v1/duplicates", { token: sofia.token });
    expectStatus(hers, 200, "Sofia (Lumen only) lists paid twice");
    expect(hers.text, "Sofia holds Lumen, not Cobalt: the row is not hers").not.toContain(dup!);
    const refused = await rig.call("POST", `/v1/duplicates/${dup}/decision`, { token: sofia.token, body: { verdict: "two_purchases" } });
    const missing = await rig.call("POST", "/v1/duplicates/dup_entseams9999/decision", { token: sofia.token, body: { verdict: "two_purchases" } });
    expect([refused.status, refused.text.replace(dup!, "X")], "like a missing one").toEqual([missing.status, missing.text.replace("dup_entseams9999", "X")]);
    expect(refused.status, "not found, never a crash").toBe(404);
    expectStatus(await rig.call("POST", `/v1/duplicates/${dup}/decision`, { token: marc.token, body: { verdict: "two_purchases" } }), 200, "Marc decides");
    expect(rig.sql(`SELECT entity_id FROM open_item WHERE movement_id = ${lit(cob)}`), "the second purchase waits for its document in Cobalt").toEqual([[COBALT]]);
  });

  it("SEAM-TODO-1 a document the job moved to Lumen is a To do row of Lumen's people, never of Aurore's", { timeout: TEST_TIMEOUT_MS }, async () => {
    seedStore(rig, "document", {
      id: "doc_entseams0001", entityId: AURORE, source: "mailbox", contentType: "application/pdf", fileName: "IW-311.pdf", fileKey: "tests/entities/IW-311.pdf",
      createdBy: null, createdAt: "2026-11-16T07:40:00+01:00", read: { supplier: "Imprimerie Wallonne", invoiceNumber: "F-2026-311", total: { cents: 41800, currency: "EUR" }, dueOn: "2026-11-10", buyer: "Centre Lumen" },
    });
    await runBuyerRouting(ctx(), at("08:00"));
    const provider = todoProviders().find((p) => p.area === "entities")?.provider;
    expect(provider, "the entities area registered its To do provider").toBeDefined();
    const rowsOf = async (personId: string) => {
      const s = await loadSession(db, personId);
      if (s === null) throw new Error(`no session for ${personId}`);
      return provider!.rowsFor({ session: s.session });
    };
    const sofias = (await rowsOf(PER.sofia)).filter((r) => r.kind === ROUTED_DOCUMENT_KIND && r.subjectId === "doc_entseams0001");
    // docs/CORE-SEAMS-V2.md "A To do provider's row": the shared shape, one row for the person it is for
    expect(sofias, "Sofia's row in the shared shape").toEqual([{
      kind: ROUTED_DOCUMENT_KIND, ownerArea: "entities", subjectType: "document", subjectId: "doc_entseams0001", title: expect.any(String),
      amount: { cents: 41800, currency: "EUR" }, dueOn: "2026-11-10", late: true, forPersonId: PER.sofia, entityId: LUMEN,
    }]);
    expect(String(sofias[0]?.title)).toMatch(/F-2026-311.*Imprimerie Wallonne|Imprimerie Wallonne.*F-2026-311/);
    expect(JSON.stringify(await rowsOf(PER.camille)), "Camille holds Aurore only").not.toContain("doc_entseams0001");
    expect(await provider!.rowsFor({ session: (await loadSession(db, PER.sofia))!.session, kinds: ["bill"] }), "another kind asked: none").toEqual([]);
  });
});
