/**
 * A small, namespace-blind reader of the two e-invoice XML dialects (CII and UBL). It reads elements by their local
 * name (`ram:ID`, `cbc:ID` and `ID` alike), never evaluates the document, and never fetches an external entity.
 */
const name = (local: string) => `(?:[A-Za-z_][\\w.-]*:)?${local}`;

/** Every block `<x:Local ...>...</x:Local>` of `xml`, outer first, in document order. */
export function blocks(xml: string, local: string): string[] {
  const re = new RegExp(`<${name(local)}(?:\\s[^>]*)?>([\\s\\S]*?)</${name(local)}>`, "g");
  return [...xml.matchAll(re)].map((m) => m[1] ?? "");
}

/** The text of the first element of that local name, entity-decoded and trimmed, or null. */
export function text(xml: string, local: string): string | null {
  const first = blocks(xml, local)[0];
  if (first === undefined || first.includes("<")) return first === undefined ? null : textOfFirstLeaf(first);
  return decode(first).trim() || null;
}

/** The text of the element reached by a path of local names: path("A", "B") is the first B inside the first A. */
export function path(xml: string, ...locals: string[]): string | null {
  let scope = xml;
  for (const local of locals.slice(0, -1)) {
    const inner = blocks(scope, local)[0];
    if (inner === undefined) return null;
    scope = inner;
  }
  return text(scope, locals[locals.length - 1] as string);
}

function textOfFirstLeaf(inner: string): string | null {
  const leaf = /<[^/!?][^>]*>([^<]*)</.exec(inner);
  return leaf?.[1] === undefined ? null : decode(leaf[1]).trim() || null;
}

function decode(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

/** "412.00" → 41200 cents; "412" → 41200; "412.5" → 41250. Null for anything else (never a float). */
export function cents(amount: string | null): number | null {
  if (amount === null) return null;
  const m = /^(-?)(\d+)(?:\.(\d{1,2})\d*)?$/.exec(amount.trim());
  if (m === null || m[1] === "-") return null;
  return Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
}

/** "20261114" (format 102) or "2026-11-14" → "2026-11-14". */
export function isoDate(value: string | null): string | null {
  if (value === null) return null;
  const v = value.trim();
  if (/^\d{8}$/.test(v)) return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}
