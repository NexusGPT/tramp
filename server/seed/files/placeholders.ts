import { deflateSync } from "node:zlib";
import { drawText, drawTurnedText, PAGE, strokeRect, writeOnePagePdf } from "../../src/adapters/pdf/pdf-writer.js";

/**
 * Placeholder file bytes for the seed's documents, bills and sent requests, so a file link of a seeded record
 * opens. Nothing here looks like a real invoice: each PDF says in large type that it is invented demo data and
 * lists only the record's own values; a photo is a plain grey page in PNG. Same input, same bytes (no clock).
 */
export const PDF_SIGNATURE = "%PDF-";
export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A one-page PDF: the warning, a title, then one "label: value" line per entry. */
export function placeholderPdf(title: string, lines: ReadonlyArray<[string, string | null]>): Uint8Array {
  const ops: string[] = [
    strokeRect({ x: 40, y: 40, w: PAGE.width - 80, h: PAGE.height - 80, lineWidth: 1 }),
    drawText("INVENTED DEMO DOCUMENT - NOT A REAL INVOICE", { x: 60, y: PAGE.height - 90, font: "bold", size: 14 }),
    drawText(title, { x: 60, y: PAGE.height - 130, font: "bold", size: 20 }),
  ];
  let y = PAGE.height - 175;
  for (const [label, value] of lines) {
    if (value === null) continue;
    ops.push(drawText(`${label}:`, { x: 60, y, font: "bold", size: 11 }), drawText(value, { x: 190, y, font: "regular", size: 11 }));
    y -= 22;
  }
  ops.push(drawTurnedText("tramp demo seed", { x: 150, y: 250, font: "bold", size: 54, grey: 0.88, degrees: 35 }));
  return writeOnePagePdf(ops.join("\n"), `${title} (invented demo data)`);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A grey 300 × 400 PNG (8-bit greyscale) with a darker frame: the stand-in for a photographed ticket. */
export function placeholderPhoto(): Uint8Array {
  const [w, h, frame] = [300, 400, 12];
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * (w + 1)] = 0; // filter: none
    for (let x = 0; x < w; x += 1) {
      const edge = x < frame || y < frame || x >= w - frame || y >= h - frame;
      raw[y * (w + 1) + 1 + x] = edge ? 0x9a : 0xe6;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 0, 0, 0, 0], 8); // bit depth 8, greyscale, deflate, no filter set, no interlace
  return new Uint8Array(Buffer.concat([Buffer.from(PNG_SIGNATURE), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())]));
}
