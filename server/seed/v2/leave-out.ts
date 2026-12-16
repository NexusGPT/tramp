import type { TableRows } from "../rows.js";

/**
 * `--leave-out <id>`: the seed without that record and every row that points at it, directly or through another
 * left-out row (a person's entity links, devices, expenses, payee account…). It lets a journey that MAKES a
 * record start from a seed without it, for example SEC-1, whose invite creates Inès Lambert (per_ines01).
 * A row is left out when one of its cells equals a left-out id or is a list holding one; its own id (the first
 * column) then joins the left-out set, until nothing changes.
 */
export function leaveOut(tables: TableRows[], ids: readonly string[]): { tables: TableRows[]; leftOut: Set<string> } {
  const out = new Set(ids);
  if (out.size === 0) return { tables, leftOut: out };
  const hits = (cell: unknown): boolean =>
    (typeof cell === "string" && out.has(cell)) || (Array.isArray(cell) && cell.some((v) => typeof v === "string" && out.has(v)));
  let kept = tables.map((t) => ({ ...t, rows: [...t.rows] }));
  for (let changed = true; changed; ) {
    changed = false;
    kept = kept.map((t) => ({
      ...t,
      rows: t.rows.filter((row) => {
        if (!row.some(hits)) return true;
        const own = row[0];
        if (typeof own === "string" && !out.has(own)) out.add(own);
        changed = true;
        return false;
      }),
    }));
  }
  for (const id of ids) {
    if (!tables.some((t) => t.rows.some((r) => r[0] === id))) throw new Error(`--leave-out ${id}: no seed record has that id`);
  }
  return { tables: kept.filter((t) => t.rows.length > 0), leftOut: out };
}
