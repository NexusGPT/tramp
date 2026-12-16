/**
 * Normalisers of the four-detail check. Each one removes only presentation (case, accents, spaces,
 * punctuation, a company suffix); it never makes two different values equal (every detail must match).
 */

/** docs/CONSTANTS.md C33, ported from prototype/matching/constants.js. */
const COMPANY_SUFFIXES: ReadonlySet<string> = new Set([
  "bv", "bvba", "srl", "sprl", "sa", "nv", "sas", "gmbh", "ltd", "vzw", "asbl", "cv", "scrl",
]);

/**
 * "GARAGE NORDIQUE SRL", "Garage Nordique S.A." and "Garage Nordique" all give "garage nordique".
 * Dots are dropped first so a dotted suffix ("S.A.", "B.V.") is one word. Word order is kept.
 */
export function supplierKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\./g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0 && !COMPANY_SUFFIXES.has(w))
    .join(" ");
}

/** Letters and digits only, lower case: "GN-0937" and "gn 0937" both give "gn0937". */
export function referenceKey(ref: string): string {
  return ref.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The 12 digits of a Belgian structured reference (+++090/1122/33417+++ or 090112233417), else null. */
export function structuredDigits(ref: string): string | null {
  const t = ref.trim();
  const m = /^(?:\+\+\+|\*\*\*)?\s*(\d{3})\s*\/?\s*(\d{4})\s*\/?\s*(\d{5})\s*(?:\+\+\+|\*\*\*)?$/.exec(t);
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

/**
 * The words of a free-text payment reference ("Facture GN-0937, merci"), each reduced by referenceKey.
 * Split on spaces and list punctuation only, so "GN-0937-2" stays one word and never equals "GN-0937".
 */
export function referenceWords(text: string): string[] {
  return text
    .split(/[\s,;:()]+/)
    .map(referenceKey)
    .filter((w) => w.length > 0);
}
