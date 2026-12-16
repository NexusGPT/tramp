/**
 * An amount as printed on a paper, read to whole cents. Both European ("1.731,40", "18,40") and English
 * ("1,731.40", "18.40") writing are read; a currency sign or code around it is ignored. Anything else (no
 * decimals, three decimals, two separators of one kind) is not an amount: null, never a guess.
 */
export function amountCents(text: string): number | null {
  const bare = text.replace(/[€$£\s]|EUR|USD|GBP|CHF/gi, "").replace(/^-/, "");
  const m = /^(\d{1,3}(?:([.,' ])\d{3})*|\d+)([.,])(\d{2})$/.exec(bare);
  if (m === null) return null;
  const [, whole, group, decimal, cents] = m;
  if (group !== undefined && group === decimal) return null;
  const units = Number((whole ?? "").replace(/[.,' ]/g, ""));
  return Number.isSafeInteger(units) ? units * 100 + Number(cents) : null;
}
