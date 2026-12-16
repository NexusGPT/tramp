/** What an e-invoice states about itself (layer 2: exact, nothing guessed; every field confidence 100). */
export interface EInvoice {
  format: "factur_x" | "cii" | "ubl";
  number: string | null;
  issuedOn: string | null;
  dueOn: string | null;
  supplierName: string | null;
  currency: string;
  totalCents: number | null;
  vatCents: number | null;
  iban: string | null;
  reference: string | null;
  lines: Array<{ description: string | null; amountCents: number; quantityMilli: number | null }>;
}

/** "1.000" → 1000 thousandths; null for anything else. */
export function milli(quantity: string | null): number | null {
  if (quantity === null) return null;
  const m = /^(\d+)(?:\.(\d{1,3})\d*)?$/.exec(quantity.trim());
  return m === null ? null : Number(m[1]) * 1000 + Number((m[2] ?? "").padEnd(3, "0"));
}

/** BE68539007547034 → BE68 5390 0754 7034 (the spacing version 1 stores). */
export function spacedIban(iban: string | null): string | null {
  if (iban === null) return null;
  const s = iban.replace(/\s+/g, "").toUpperCase();
  return s.length === 0 ? null : (s.match(/.{1,4}/g) ?? []).join(" ");
}
