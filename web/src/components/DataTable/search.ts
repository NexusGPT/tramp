/** One search idiom for the whole app: a word matches when it appears anywhere in the text,
 *  whatever its case and its accents ("lefevre" finds "Camille Lefèvre", "PROPRETE" finds "Propreté Nova"). */

export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en");
}

/** true when every word of the query appears in one of the texts. An empty query matches everything. */
export function matchesSearch(query: string, ...texts: readonly (string | undefined)[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fold(texts.filter(Boolean).join(" "));
  return words.every((w) => hay.includes(w));
}
