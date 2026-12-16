import { inflateSync } from "node:zlib";

/**
 * The XML files embedded in a PDF (PDF/A-3 attachments: Factur-X puts `factur-x.xml`, ZUGFeRD `zugferd-invoice.xml`
 * or `xrechnung.xml`). It looks only at objects whose dictionary says `/Type /EmbeddedFile`, takes `/Length` bytes of
 * their stream, and inflates FlateDecode. A stream that does not inflate is skipped, never guessed.
 */
const MAX_INFLATED = 5 * 1024 * 1024;

export function embeddedXml(bytes: Uint8Array): string[] {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") return [];
  const text = buf.toString("latin1");
  const out: string[] = [];
  const dict = /<<((?:(?!>>\s*stream)[\s\S]){0,2000}?\/Type\s*\/EmbeddedFile[\s\S]{0,2000}?)>>\s*stream\r?\n/g;
  for (const m of text.matchAll(dict)) {
    const body = m[1] ?? "";
    const start = (m.index ?? 0) + m[0].length;
    const declared = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(body);
    const end = declared !== null ? start + Number(declared[1]) : text.indexOf("endstream", start);
    if (end <= start || end > buf.length) continue;
    const raw = buf.subarray(start, end);
    try {
      const data = /\/FlateDecode/.test(body) ? inflateSync(raw, { maxOutputLength: MAX_INFLATED }) : raw;
      const xml = data.toString("utf8");
      if (xml.trimStart().startsWith("<")) out.push(xml);
    } catch {
      continue;
    }
  }
  return out;
}
