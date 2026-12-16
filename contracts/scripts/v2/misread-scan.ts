/**
 * The misread scan: every version 2 record field whose type or nullability disagrees with the area file's own words,
 * as the generators copied them into .describe() (docs/lanes/schema-seams-v2.md "Misread class").
 * Run from the repository root: npx tsx contracts/scripts/v2/misread-scan.ts [--json]
 * Prints one line per suspect field and exits 1 when any is left that contracts/scripts/v2/misread-accepted.json
 * does not list with a reason (a field read right, whose words only look wrong).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { V2 } from "../../src/index.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Z = any;
const HERE = dirname(fileURLToPath(import.meta.url));

function unwrap(s: Z): { inner: Z; nullable: boolean; desc: string } {
  let nullable = false;
  let cur = s;
  let desc: string = s.description ?? "";
  for (;;) {
    desc ||= cur.description ?? "";
    const t = cur.def.type;
    if (t === "nullable" || t === "optional") {
      nullable = true;
      cur = cur.def.innerType;
    } else if (t === "default" || t === "readonly") cur = cur.def.innerType;
    else if (t === "pipe") cur = cur.def.in;
    else return { inner: cur, nullable, desc: desc || (cur.description ?? "") };
  }
}
function kindOf(s: Z): string {
  const t = s.def.type;
  if (t === "string") {
    const f = s._zod.bag?.format;
    return f === "date" ? "date" : f === "datetime" ? "instant" : "text";
  }
  if (t === "number") return "number";
  if (t === "boolean") return "bool";
  if (t === "enum") return "enum";
  if (t === "array") return `array:${kindOf(unwrap(s.def.element).inner)}`;
  if (t === "object") {
    const keys = Object.keys(s.def.shape).sort().join(",");
    return keys.startsWith("cents,currency") ? "money" : "object";
  }
  return "json";
}
const STOP = new Set(["these", "those", "the", "it", "its", "which", "written", "read", "links", "each", "every", "both", "this", "that", "when", "where", "with", "and", "or", "accounts"]);

export interface Suspect { record: string; field: string; kind: string; nullable: boolean; desc: string; why: string }
export function scan(): Suspect[] {
  const out: Suspect[] = [];
  for (const [record, schema] of Object.entries(V2.V2_RECORDS as Record<string, Z>)) {
    const obj = unwrap(schema).inner;
    if (obj.def.type !== "object") continue;
    for (const [field, fs] of Object.entries(obj.def.shape as Record<string, Z>)) {
      const { inner, nullable, desc } = unwrap(fs);
      const k = kindOf(inner);
      const d = desc.toLowerCase();
      const head = d.split(/[:;]/)[0]!;
      const push = (why: string) => out.push({ record, field, kind: k, nullable, desc, why });
      if (STOP.has(field) || /^[a-z]+$/.test(field) && STOP.has(field)) push("a word of a sentence read as a field");
      if (/^(int|integer)\b(?!\[)/.test(head) && !k.startsWith("number")) push("the area says int");
      if (/\b(int|integer)\[\]/.test(head) && k !== "array:number") push("the area says int[]");
      if (/^(bool|boolean)\b/.test(head) && k !== "bool") push("the area says bool");
      if (/^instant\b/.test(head) && k !== "instant") push("the area says instant");
      if (/^date\b/.test(head) && k !== "date") push("the area says date");
      if (/^text\b(?!\[)/.test(head) && (k === "number" || k === "bool")) push("the area says text");
      if (/^jsonb?\b/.test(head) && k !== "json" && k !== "object") push("the area says jsonb");
      if (/^money\b/.test(head) && k !== "money") push("the area says Money");
      if (/^text\[\]/.test(head) && !k.startsWith("array")) push("the area says text[]");
      if (/^(`[a-z0-9_]+`(,| or| and|\/)\s*){1,}`[a-z0-9_]+`/.test(head) && k === "text") push("the area lists values: an enum");
      if (nullable && /(^|[\s(,;])(yes|req|required)([\s),;]|$)/.test(head) && !/required (when|for|if|unless|on|to)\b|yes to\b|yes when/.test(d)) push("the area says required");
      if (nullable && /\bdefault\b/.test(head) && !/\bno default\b/.test(head)) push("the area gives a default: never null");
      if (!nullable && /(^|[\s(,;])(opt|optional|no)([\s),;:]|$)/.test(head) && !/\bno default\b/.test(head)) push("the area says optional");
    }
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const accepted = JSON.parse(readFileSync(join(HERE, "misread-accepted.json"), "utf8")) as Record<string, string>;
  const left = scan().filter((s) => !(`${s.record}.${s.field}` in accepted));
  if (process.argv.includes("--json")) console.log(JSON.stringify(left, null, 1));
  else for (const s of left) console.log(`${s.record}.${s.field} [${s.kind}${s.nullable ? "?" : ""}] ${s.why} :: ${s.desc.slice(0, 110)}`);
  console.log(`misread scan: ${left.length} suspect fields left (${Object.keys(accepted).length} accepted with a reason)`);
  process.exit(left.length ? 1 : 0);
}
