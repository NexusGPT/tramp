import { ApiFailure, type PdfPort } from "../../ports/index.js";
import { IsoDate, Money, SheetLanguage } from "@tramp/contracts";
import { PAGE, drawText, drawTurnedText, strokeRect, writeOnePagePdf } from "./pdf-writer.js";
import { SHEET_TEXT } from "./sheet-text.js";
import { wrap } from "./wrap.js";

export { SHEET_TEXT } from "./sheet-text.js";
export { wrap } from "./wrap.js";

/**
 * The "expected document, no accounting value" sheet (R-008): what an entity expects to receive
 * for ONE payment it already made, built only from the payment's own data.
 * It must never look like an invoice (PRD non-goal): no invoice number, no VAT, no total,
 * no line items, no supplier letterhead; it says in words that it is not an invoice.
 */
export type ExpectedSheetInput = Parameters<PdfPort["expectedDocument"]>[0];

/** The English mark and title (the PRD's words); each language's own are in SHEET_TEXT. */
export const SHEET_MARK = SHEET_TEXT.en.mark;
export const SHEET_TITLE = SHEET_TEXT.en.title;
const MARGIN = 56;
const VALUE_X = 220;
const RIGHT = PAGE.width - MARGIN;
/** A value longer than this many lines is cut with "...", so the sheet always stays one page. */
const MAX_VALUE_LINES = 3;
const MAX_TEXT_LINES = 4;

/** "2026-10-17" → "17 Oct 2026" (en), "17 oct. 2026" (fr), "17 okt. 2026" (nl). */
export function sheetDate(date: string, language: SheetLanguage = "en"): string {
  const [y, m, d] = date.split("-");
  return `${Number(d)} ${SHEET_TEXT[language].months[Number(m) - 1] ?? "?"} ${y}`;
}

/** The amount as the sheet prints it: "EUR 1,731.40" (en), "1 731,40 EUR" (fr), "EUR 1.731,40" (nl). */
export function sheetAmount(amount: Money, language: SheetLanguage = "en"): string {
  return SHEET_TEXT[language].amount(amount);
}

/** Refuses input the contract would refuse: a malformed amount or date, an empty name. */
function checkInput(input: ExpectedSheetInput): void {
  const fields: Array<{ path: string; problem: string }> = [];
  const amount = Money.safeParse(input.amount);
  if (!amount.success) fields.push({ path: "amount", problem: amount.error.issues.map((i) => i.message).join("; ") });
  if (!IsoDate.safeParse(input.paidOn).success) fields.push({ path: "paidOn", problem: "not a YYYY-MM-DD date" });
  if (!SheetLanguage.safeParse(input.language).success) fields.push({ path: "language", problem: "not fr, nl or en" });
  for (const key of ["entityName", "supplier", "accountLabel"] as const) {
    if (input[key].trim().length === 0) fields.push({ path: key, problem: "empty" });
  }
  if (fields.length > 0) throw new ApiFailure("invalid", "the expected-document sheet cannot be drawn from this payment", { fields });
}

/** Draws the sheet and returns the one-page PDF. */
export function drawExpectedSheet(input: ExpectedSheetInput): Uint8Array {
  checkInput(input);
  const text = SHEET_TEXT[input.language];
  const ops: string[] = [];
  // a faint diagonal "NOT AN INVOICE" in the empty lower half, under nothing else
  ops.push(drawTurnedText(text.watermark, { x: 130, y: 80, font: "bold", size: 54, grey: 0.9, degrees: 30 }));

  // the mark, in a box across the top
  ops.push(strokeRect({ x: MARGIN, y: 744, w: RIGHT - MARGIN, h: 42, lineWidth: 1.5 }));
  ops.push(drawText(text.mark, { x: MARGIN + 16, y: 760, font: "bold", size: 15 }));

  ops.push(drawText(text.title, { x: MARGIN, y: 700, font: "bold", size: 20 }));
  let y = 672;
  const paragraph = (text: string, grey = 0) => {
    for (const l of wrap(text, "regular", 11, RIGHT - MARGIN, MAX_TEXT_LINES)) {
      ops.push(drawText(l, { x: MARGIN, y, font: "regular", size: 11, grey }));
      y -= 16;
    }
  };
  paragraph(text.intro(input.entityName));

  y -= 22;
  const rows: Array<[string, string]> = [
    [text.labels.supplier, input.supplier],
    [text.labels.amount, sheetAmount(input.amount, input.language)],
    [text.labels.paidOn, sheetDate(input.paidOn, input.language)],
    [text.labels.reference, input.reference ?? text.noReference],
    [text.labels.account, input.accountLabel],
    [text.labels.paidBy, input.entityName],
  ];
  for (const [label, value] of rows) {
    ops.push(drawText(label, { x: MARGIN, y, font: "bold", size: 10, grey: 0.4 }));
    for (const l of wrap(value, "regular", 13, RIGHT - VALUE_X, MAX_VALUE_LINES)) {
      ops.push(drawText(l, { x: VALUE_X, y, font: "regular", size: 13 }));
      y -= 18;
    }
    y -= 10;
  }

  y -= 14;
  paragraph(text.request(input.entityName));

  ops.push(drawText(text.footer, { x: MARGIN, y: 48, font: "regular", size: 8, grey: 0.45 }));
  return writeOnePagePdf(ops.join("\n"), `${text.mark}: ${input.supplier}`);
}
