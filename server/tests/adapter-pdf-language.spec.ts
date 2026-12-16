import { Entity } from "@tramp/contracts";
import { describe, expect, it } from "vitest";
import { createPdfPort } from "../src/adapters/pdf/index.js";
import { ApiFailure, readEnv } from "../src/ports/index.js";
import { GARAGE_NORDIQUE, hasPdftotext, popplerText, shownTexts } from "./fixtures/contract/pdf-text.js";

const port = createPdfPort(readEnv({}));

/**
 * The sheet in the entity's language (a language per entity, default French; Belgian
 * suppliers read French or Dutch). An entity row written before the setting existed reads French.
 */
describe("adapter-pdf: the sheet speaks the entity's language", () => {
  const facts: Record<"fr" | "nl", string[]> = {
    fr: ["document attendu, sans valeur comptable", "1 731,40 EUR", "17 oct. 2026", "GN-0937", "Fournisseur", "Montant payé", "Payé le", "Communication du paiement"],
    nl: ["verwacht document, zonder boekhoudkundige waarde", "EUR 1.731,40", "17 okt. 2026", "GN-0937", "Leverancier", "Betaald bedrag", "Betaald op", "Mededeling bij de betaling"],
  };
  const english = ["expected document, no accounting value", "Supplier", "Amount paid", "Paid on", "EUR 1,731.40", "17 Oct 2026", "none on the payment"];

  for (const language of ["fr", "nl"] as const) {
    it(`PDF-0${language === "fr" ? "13" : "14"} Garage Nordique in ${language}: the mark, the amount, the date and the labels, no English left`, async () => {
      const out = await port.expectedDocument({ ...GARAGE_NORDIQUE, language });
      expect(out.pages).toBe(1);
      const texts = shownTexts(out.bytes);
      for (const fact of facts[language]) expect(texts).toContain(fact);
      for (const word of english) expect(texts).not.toContain(word);
    });
  }

  it("PDF-015 French and Dutch never read like an invoice: no number, VAT, total, due date or line items; each says it is not one", async () => {
    const say = { fr: ["Cette feuille n'est ni une facture ni un reçu.", "PAS UNE FACTURE"], nl: ["Dit blad is geen factuur en geen ontvangstbewijs.", "GEEN FACTUUR"] };
    for (const language of ["fr", "nl"] as const) {
      const text = shownTexts((await port.expectedDocument({ ...GARAGE_NORDIQUE, language })).bytes).join("\n");
      for (const sentence of say[language]) expect(text).toContain(sentence);
      for (const banned of [/n°\s*de facture|numéro de facture|factuurnummer|factuurnr/i, /\bTVA\b|\bBTW\b|\bVAT\b/i, /\btotal\b|\btotaal\b/i, /échéance|vervaldatum|vervaldag/i, /prix unitaire|quantité|eenheidsprijs|aantal/i]) {
        expect(text).not.toMatch(banned);
      }
    }
  });

  it.runIf(hasPdftotext)("PDF-016 poppler reads the French and Dutch sheets, accents included", async () => {
    const fr = popplerText((await port.expectedDocument({ ...GARAGE_NORDIQUE, language: "fr" })).bytes);
    for (const fact of ["document attendu, sans valeur comptable", "1 731,40 EUR", "17 oct. 2026", "Établie par tramp", "reçu"]) expect(fr).toContain(fact);
    const nl = popplerText((await port.expectedDocument({ ...GARAGE_NORDIQUE, language: "nl" })).bytes);
    for (const fact of ["verwacht document, zonder boekhoudkundige waarde", "EUR 1.731,40", "17 okt. 2026"]) expect(nl).toContain(fact);
  });

  it("PDF-017 a language outside fr, nl, en is refused as invalid, naming the field", async () => {
    const err = await port.expectedDocument({ ...GARAGE_NORDIQUE, language: "de" as "fr" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiFailure);
    expect((err as ApiFailure).fields?.map((f) => f.path)).toContain("language");
  });

  it("PDF-018 an entity written before the setting existed reads French (load-boundary default)", () => {
    const legacy = Entity.parse({
      id: "ent_aurore01",
      organisationId: "org_centres01",
      name: "Centre Aurore",
      mailbox: null,
      bankAccounts: [],
      approvalThreshold: { cents: 50000, currency: "EUR" },
      chaseRemindEveryDays: 5,
      chaseHandOverAfterDays: 14,
      createdAt: "2026-01-05T09:00:00+01:00",
    });
    expect(legacy.sheetLanguage).toBe("fr");
  });
});
