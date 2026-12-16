/**
 * The email of a supplier request (vendors.md W7, SUP-24), in plain text. Values from outside (names) are text,
 * never markup. The form link is written at send time over the `{link}` mark: the draft never holds a live link.
 */
export const LINK_MARK = "{link}";

const ASK_WORDS: Record<string, string> = {
  bank_account: "your bank account (IBAN and holder name)",
  bank_details: "your bank account (IBAN and holder name)",
  tax_details: "your VAT number",
  invoice_copy: "a copy of your invoice",
};

/** True when an ask is answered on the supplier form (the request then carries a one-use link). */
export function needsForm(ask: string): boolean {
  return ask !== "invoice_copy";
}

function askWords(ask: string): string {
  return ASK_WORDS[ask] ?? (ask.startsWith("file:") ? `the file: ${ask.slice(5).replace(/_/g, " ")}` : ask);
}

export function requestSubject(entityName: string): string {
  return `${entityName}: a request for your details`;
}

export function requestText(entityName: string, asks: readonly string[], linkEndsOn: string | null): string {
  const lines = [`Hello,`, ``, `${entityName} asks you for:`, ...asks.map((a) => `- ${askWords(a)}`), ``];
  if (asks.some(needsForm)) lines.push(`Please answer on this secure page: ${LINK_MARK}`, `The link works until ${linkEndsOn ?? "its end date"}.`, ``);
  else lines.push(`Please reply to this email with it.`, ``);
  lines.push(`Thank you,`, entityName);
  return lines.join("\n");
}

/** The form link as the supplier opens it (the W8 public page). */
export function formLink(publicUrl: string | undefined, token: string): string {
  return `${(publicUrl ?? "").replace(/\/+$/, "")}/supplier-form/${token}`;
}
