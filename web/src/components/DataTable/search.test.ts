/* One search idiom: a part of a word is enough, and case and accents do not count. */
import { describe, expect, it } from "vitest";
import { fold, matchesSearch } from "./search";

describe("matchesSearch", () => {
  it("finds a word inside a name, whatever its case and accents", () => {
    expect(matchesSearch("lefevre", "Camille Lefèvre")).toBe(true);
    expect(matchesSearch("PROPRETE", "Propreté Nova SRL")).toBe(true);
    expect(matchesSearch("hôtel", "Hotel du Midi")).toBe(true);
    expect(matchesSearch("verre", "Atelier Verre & Fils")).toBe(true);
  });

  it("needs every word, in one of the texts or another", () => {
    expect(matchesSearch("delvaux 121", "Delvaux Transport", "DT-2026-121")).toBe(true);
    expect(matchesSearch("delvaux 118", "Delvaux Transport", "DT-2026-121")).toBe(false);
  });

  it("matches everything on an empty query, and nothing missing", () => {
    expect(matchesSearch("", "anything")).toBe(true);
    expect(matchesSearch("   ", "anything")).toBe(true);
    expect(matchesSearch("quartz")).toBe(false);
  });

  it("folds accents and case", () => {
    expect(fold("Intérieur À Côté")).toBe("interieur a cote");
  });
});
