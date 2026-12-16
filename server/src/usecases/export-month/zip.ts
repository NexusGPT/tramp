import { crc32, deflateRawSync } from "node:zlib";

/** One file of a zip archive: its path inside the archive (UTF-8) and its bytes. */
export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}

function writeLe(value: number, width: 2 | 4): Buffer {
  const b = Buffer.alloc(width);
  if (width === 2) b.writeUInt16LE(value);
  else b.writeUInt32LE(value);
  return b;
}

/** [value, bytes] little-endian fields, in the order of a zip record. */
const le = (fields: Array<[number, 2 | 4]>) => Buffer.concat(fields.map(([v, w]) => writeLe(v, w)));

/**
 * A zip archive (deflate, UTF-8 names, no zip64), stamped with the wall time written in `at`
 * (an ISO instant as the service clock gives it, YYYY-MM-DDTHH:MM:SS+01:00: the Brussels digits are used as they are).
 * More than 65,535 files or 4 GB throws a plain Error (a 500 with the reason).
 */
export function zip(entries: ZipEntry[], at: string): Buffer {
  const n = (from: number, length = 2) => Number(at.slice(from, from + length));
  const time = (n(11) << 11) | (n(14) << 5) | (n(17) >> 1);
  const date = ((n(0, 4) - 1980) << 9) | (n(5) << 5) | n(8);
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  if (entries.length > 0xffff) throw new Error("zip: more files than a zip without zip64 holds");
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const data = deflateRawSync(e.bytes);
    // version 2.0, flag bit 11 (UTF-8 name), method 8 (deflate), time, date, crc, sizes, name length, no extra field
    const head: Array<[number, 2 | 4]> = [[20, 2], [0x0800, 2], [8, 2], [time, 2], [date, 2], [crc32(e.bytes), 4], [data.length, 4], [e.bytes.length, 4], [name.length, 2], [0, 2]];
    parts.push(le([[0x04034b50, 4], ...head]), name, data);
    // central record: made by 2.0, the same head, no comment, disk 0, no attributes, offset of the local record
    central.push(le([[0x02014b50, 4], [20, 2], ...head, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), name);
    offset += 30 + name.length + data.length;
    if (offset > 0xffffffff) throw new Error("zip: larger than a zip without zip64 holds");
  }
  const dir = Buffer.concat(central);
  return Buffer.concat([...parts, dir, le([[0x06054b50, 4], [0, 2], [0, 2], [entries.length, 2], [entries.length, 2], [dir.length, 4], [offset, 4], [0, 2]])]);
}
