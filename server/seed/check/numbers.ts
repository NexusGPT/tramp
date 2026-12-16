import { percentHalfUp } from "@tramp/contracts";
import type pg from "pg";
import type { Check } from "./report.js";
import { expectEqual } from "./report.js";

/**
 * The shared numbers, read back from the loaded database with the contract's OWN queries (docs/CONTRACT.md
 * "## Shared numbers" 1 and 2; rows 1, 3, 4 and the matched share verbatim), against the drawn values
 * (contracts/examples getTodo.camille, getGroup.marc, listMovements.aurore-november). Row 2 (bills) of a person's
 * To do is "bills in to_approve the person may approve": on the seed that is Aurore's one bill, Delvaux at step 1,
 * which Camille approves. Its late flag computes the lateCount definition ("bill rows past their due date"),
 * where the contract's query writes `false`.
 */
const WAITING_SQL = `
SELECT 'document' AS kind, o.entity_id, m.id AS record_id, m.amount_cents AS cents, (o.state = 'late') AS late, m.date AS paid_on
FROM open_item o JOIN movement m ON m.id = o.movement_id
WHERE o.entity_id = ANY($1)
  AND (o.state IN ('waiting','late') OR ($2 AND o.state IN ('handed_over','reason_pending')))
  AND NOT EXISTS (SELECT 1 FROM duplicate d WHERE d.verdict IS NULL AND d.second_movement_id = o.movement_id)
  AND NOT EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = o.movement_id AND p.state = 'uncertain')
UNION ALL
SELECT 'paid_twice', d.entity_id, d.id, m.amount_cents, false, m.date
FROM duplicate d JOIN movement m ON m.id = d.second_movement_id
WHERE d.entity_id = ANY($1) AND d.verdict IS NULL
UNION ALL
SELECT 'pair', m.entity_id, min(p.id), m.amount_cents, false, m.date
FROM pair p JOIN movement m ON m.id = p.movement_id
WHERE m.entity_id = ANY($1) AND p.state = 'uncertain'
GROUP BY m.id, m.entity_id, m.amount_cents, m.date
UNION ALL
SELECT 'bill', b.entity_id, b.id, b.total_cents, (b.due_on < $3::date), NULL
FROM bill b
WHERE b.entity_id = ANY($1) AND b.stage = 'to_approve'`;

const MATCHED_SQL = `
SELECT count(*) AS total,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure','confirmed'))
                           OR EXISTS (SELECT 1 FROM open_item o WHERE o.movement_id = m.id AND o.state = 'closed')) AS matched
FROM movement m
WHERE m.entity_id = ANY($1) AND m.direction = 'out' AND m.date >= $2 AND m.date < $3`;

interface Row { kind: string; cents: string; late: boolean; paid_on: string | null }
export interface Waiting { count: number; cents: number; late: number; oldest: string | null; byKind: Record<string, { count: number; cents: number; late: number }> }

export async function waitingOf(client: pg.Client, entityIds: string[], wide: boolean, today: string): Promise<Waiting> {
  // The contract's query, wrapped: a date column would come back as a JS Date at local midnight (a day early in UTC).
  const sql = `SELECT kind, cents, late, to_char(paid_on, 'YYYY-MM-DD') AS paid_on FROM (${WAITING_SQL}) w`;
  const rows = (await client.query<Row>(sql, [entityIds, wide, today])).rows;
  const byKind: Waiting["byKind"] = {};
  for (const r of rows) {
    const k = (byKind[r.kind] ??= { count: 0, cents: 0, late: 0 });
    k.count += 1;
    k.cents += Number(r.cents);
    k.late += r.late ? 1 : 0;
  }
  const docs = rows.filter((r) => r.kind === "document" && r.paid_on !== null).map((r) => r.paid_on!).sort();
  return { count: rows.length, cents: rows.reduce((s, r) => s + Number(r.cents), 0), late: rows.filter((r) => r.late).length, oldest: docs[0] ?? null, byKind };
}

export async function matchedOf(client: pg.Client, entityIds: string[], month: string): Promise<{ matched: number; total: number; percent: number | null }> {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const r = (await client.query<{ total: string; matched: string }>(MATCHED_SQL, [entityIds, `${month}-01`, next])).rows[0]!;
  return { matched: Number(r.matched), total: Number(r.total), percent: percentHalfUp(Number(r.matched), Number(r.total)) };
}

/** The drawn numbers, per centre: To do of Camille = Aurore's Group row; Group total = the sum of its rows. */
const GROUP = [
  { id: "ent_aurore01", count: 6, cents: 770613, late: 2, oldest: "2026-10-17", matched: 60, total: 64, percent: 94, share: 72 },
  { id: "ent_lumen001", count: 3, cents: 214000, late: 0, oldest: "2026-11-03", matched: 58, total: 60, percent: 97, share: 20 },
  { id: "ent_cobalt01", count: 2, cents: 86000, late: 0, oldest: "2026-11-09", matched: 68, total: 69, percent: 99, share: 8 },
];

export async function checkNumbers(client: pg.Client, camilleScope: string[], today: string): Promise<Check[]> {
  const out: Check[] = [];
  const todo = await waitingOf(client, camilleScope, false, today);
  out.push(expectEqual("Camille's To do: items, cents, late, oldest paid", [todo.count, todo.cents, todo.late, todo.oldest], [6, 770613, 2, "2026-10-17"]));
  out.push(expectEqual("Camille's To do cards (document, bill, paid_twice, pair)", ["document", "bill", "paid_twice", "pair"].map((k) => todo.byKind[k] ?? null), [
    { count: 3, cents: 321634, late: 2 }, { count: 1, cents: 163346, late: 0 }, { count: 1, cents: 188101, late: 0 }, { count: 1, cents: 97532, late: 0 },
  ]));
  const measured: number[] = [];
  for (const g of GROUP) {
    const w = await waitingOf(client, [g.id], true, today);
    measured.push(w.cents);
    out.push(expectEqual(`Group row ${g.id}: items, cents, late, oldest paid`, [w.count, w.cents, w.late, w.oldest], [g.count, g.cents, g.late, g.oldest]));
    const share = await matchedOf(client, [g.id], "2026-11");
    out.push(expectEqual(`Matched ${g.id}, November`, [share.matched, share.total, share.percent], [g.matched, g.total, g.percent]));
  }
  const groupCents = measured.reduce((s, c) => s + c, 0);
  out.push(expectEqual("Group total cents", groupCents, 1070613));
  GROUP.forEach((g, i) => out.push(expectEqual(`Group share of waiting ${g.id}`, percentHalfUp(measured[i]!, groupCents), g.share)));
  return out;
}
