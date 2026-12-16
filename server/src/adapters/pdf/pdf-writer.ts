/**
 * A minimal one-page PDF 1.4 writer: one A4 page, the two standard fonts Helvetica and
 * Helvetica-Bold in WinAnsiEncoding, an uncompressed content stream. No dependency, no clock:
 * the same content always gives the same bytes.
 *
 * Text is passed as JavaScript strings; `pdfString` turns one into a PDF literal string that stays
 * 7-bit ASCII (bytes 0x80-0xFF as octal escapes), so a byte count equals a character count.
 */

export const PAGE = { width: 595, height: 842 } as const;
export type FontName = "regular" | "bold";
const FONT_RESOURCE: Record<FontName, string> = { regular: "F1", bold: "F2" };

/** WinAnsiEncoding bytes 0x80-0x9F (PDF 32000-1, Annex D). */
const WIN_ANSI_HIGH: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88,
  "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93,
  "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b,
  "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

/** One character to its WinAnsi byte; a letter outside the set loses its accent; anything else is '?'. */
function winAnsiByte(ch: string): number {
  const code = ch.codePointAt(0) ?? 0x3f;
  if (code < 0x20 || code === 0x7f) return 0x20; // tab, new line, controls: a space
  if (code <= 0x7e || (code >= 0xa0 && code <= 0xff)) return code;
  const high = WIN_ANSI_HIGH[ch];
  if (high !== undefined) return high;
  const base = ch.normalize("NFD").replace(/\p{M}/gu, "");
  if (base.length === 1 && base !== ch) return winAnsiByte(base);
  return 0x3f;
}

/** The WinAnsi bytes of a text, one byte per character. */
export function winAnsiBytes(text: string): number[] {
  return Array.from(text, winAnsiByte);
}

/** A PDF literal string `( … )` for a text drawn in a WinAnsi font. */
export function pdfString(text: string): string {
  let out = "(";
  for (const b of winAnsiBytes(text)) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += `\\${String.fromCharCode(b)}`;
    else if (b >= 0x80) out += `\\${b.toString(8).padStart(3, "0")}`;
    else out += String.fromCharCode(b);
  }
  return `${out})`;
}

/** Helvetica advance widths (Adobe AFM, 1/1000 em) for the printable ASCII range 0x20-0x7E. */
const HELVETICA_ASCII = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
/** No Helvetica-Bold glyph is wider than its Helvetica twin times this (widest ratio: '"' 474/355). */
const BOLD_FACTOR = 1.34;
/** A byte outside ASCII is measured as the widest Latin letter, so a line never overflows. */
const WIDE_FALLBACK = 1000;

/** The drawn width of a text, in points, never under the real width. */
export function textWidth(text: string, font: FontName, size: number): number {
  let units = 0;
  for (const b of winAnsiBytes(text)) units += b >= 0x20 && b <= 0x7e ? (HELVETICA_ASCII[b - 0x20] ?? WIDE_FALLBACK) : WIDE_FALLBACK;
  return (units * size * (font === "bold" ? BOLD_FACTOR : 1)) / 1000;
}

/** Content-stream operators to draw one line of text at (x, y) with a grey level (0 black, 1 white). */
export function drawText(text: string, at: { x: number; y: number; font: FontName; size: number; grey?: number }): string {
  const grey = (at.grey ?? 0).toFixed(2);
  return `BT ${grey} g /${FONT_RESOURCE[at.font]} ${at.size} Tf ${at.x} ${at.y} Td ${pdfString(text)} Tj ET`;
}

/** Content-stream operators to draw text turned by `degrees` around its start point. */
export function drawTurnedText(text: string, at: { x: number; y: number; font: FontName; size: number; grey: number; degrees: number }): string {
  const r = (at.degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(r).toFixed(4), Math.sin(r).toFixed(4)];
  return `BT ${at.grey.toFixed(2)} g /${FONT_RESOURCE[at.font]} ${at.size} Tf ${c} ${s} -${s} ${c} ${at.x} ${at.y} Tm ${pdfString(text)} Tj ET`;
}

/** Content-stream operators to stroke a rectangle. */
export function strokeRect(r: { x: number; y: number; w: number; h: number; lineWidth: number }): string {
  return `${r.lineWidth} w 0 G ${r.x} ${r.y} ${r.w} ${r.h} re S`;
}

/**
 * Assembles the file: catalog, pages, one page, two fonts, the content stream, then the
 * cross-reference table whose offsets point at each `N 0 obj`.
 */
export function writeOnePagePdf(content: string, title: string): Uint8Array {
  const font = (base: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    font("Helvetica"),
    font("Helvetica-Bold"),
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Title ${pdfString(title)} /Producer (tramp) >>`,
  ];
  let file = "%PDF-1.4\n%âãÏÓ\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(file.length);
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) file += `${String(o).padStart(10, "0")} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Uint8Array.from(file, (ch) => ch.charCodeAt(0) & 0xff);
}
