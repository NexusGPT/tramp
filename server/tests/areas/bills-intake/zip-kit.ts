import { inflateRawSync } from "node:zlib";

/** The files of a ZIP the service wrote (stored entries or raw deflate), by name. */
export function unzip(buf: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = buf.indexOf("PK\u0003\u0004"); i >= 0; i = buf.indexOf("PK\u0003\u0004", i + 4)) {
    const [method, size, nameLen, extra] = [buf.readUInt16LE(i + 8), buf.readUInt32LE(i + 18), buf.readUInt16LE(i + 26), buf.readUInt16LE(i + 28)];
    const start = i + 30 + nameLen + extra;
    const data = buf.subarray(start, start + size);
    out[buf.subarray(i + 30, i + 30 + nameLen).toString("utf8")] = (method === 8 ? inflateRawSync(data) : data).toString("utf8");
  }
  return out;
}
