import type pg from "pg";
import { checkChase } from "../check/chase.js";
import { checkMatching } from "../check/matching.js";
import { checkNumbers } from "../check/numbers.js";
import { checkRecords } from "../check/records.js";
import type { Need } from "../data/v2/needs.js";
import { DEMO_TODAY } from "../kit.js";

/**
 * Reads the loaded database back: every "needs first" record of docs/JOURNEYS.md version 2 that a seed row
 * provides, by its id (seed and v1 rows), and the demo values the brief names. Records waiting for a store with
 * no table, and records the walk makes, are listed and counted, never read. A seeded record not found fails.
 */
export interface V2Check {
  ok: boolean;
  line: string;
}

const ident = (n: string) => `"${n.replace(/"/g, '""')}"`;

async function found(client: pg.Client, table: string, key: string, id: string): Promise<boolean> {
  const res = await client.query(`SELECT 1 FROM ${ident(table)} WHERE ${ident(key)} = $1 LIMIT 1`, [id]);
  return (res.rowCount ?? 0) > 0;
}

async function value(client: pg.Client, sql: string, params: unknown[]): Promise<string> {
  const res = await client.query(sql, params);
  return res.rows.map((r) => Object.values(r as Record<string, unknown>).join(" ")).join(", ");
}

export async function checkNeeds(client: pg.Client, needs: Need[], leftOut: ReadonlySet<string>): Promise<V2Check[]> {
  const out: V2Check[] = [];
  const read = new Set<string>();
  for (const n of needs) {
    if (n.from === "walk" || n.from === "missing") continue;
    const tag = `${n.table}:${n.id}`;
    if (read.has(tag)) continue;
    read.add(tag);
    if (leftOut.has(n.id)) {
      out.push({ ok: true, line: `left out  ${n.step} ${n.table} ${n.id} (--leave-out): ${n.need}` });
      continue;
    }
    const ok = await found(client, n.table, n.key ?? "id", n.id);
    out.push({ ok, line: `${ok ? "ok  " : "FAIL"}      ${n.step} ${n.table} ${n.id} (${n.from}): ${n.need}` });
  }
  return out;
}

/** The demo values of the brief in the base: the three centres, Delvaux €1,633.46, Garage Nordique €1,731.40, today
 * the "Purchases" program of each organisation (lead's ruling, wave 2b) (Brasserie du Parc €86.40 comes with EXP-1,
 * step-check.ts). */
export async function checkValues(client: pg.Client, today: string | undefined): Promise<V2Check[]> {
  const centres = await value(client, "SELECT name FROM entity WHERE id = ANY($1) ORDER BY name", [["ent_aurore01", "ent_lumen001", "ent_cobalt01"]]);
  const delvaux = await value(client, "SELECT total_cents FROM bill WHERE id = $1", ["bill_dt2026118"]);
  const garage = await value(client, "SELECT amount_cents, date FROM movement WHERE id = $1", ["mv_gn20261017"]);
  const ready = await value(client, "SELECT count(*) FROM coding WHERE state = 'ready'", []);
  const programs = await value(client, "SELECT organisation_id, count(*) FROM spend_program WHERE name = 'Purchases' AND kind = 'standard' AND state = 'published' GROUP BY organisation_id ORDER BY organisation_id", []);
  return [
    { ok: centres === "Centre Aurore, Centre Cobalt, Centre Lumen", line: `value     the three centres: ${centres}` },
    { ok: delvaux === "163346", line: `value     Delvaux bill bill_dt2026118: ${delvaux} cents (€1,633.46)` },
    { ok: garage.startsWith("173140 "), line: `value     Garage Nordique mv_gn20261017: ${garage}` },
    { ok: programs === "org_demogroup 1, org_solo00001 1, org_team00001 1", line: `value     one published "Purchases" program per organisation: ${programs}` },
    { ok: Number(ready) > 0, line: `value     ready codings of October (SYNC-2.1 reads them): ${ready}` },
    { ok: DEMO_TODAY === "2026-11-17" && (today === undefined || today === DEMO_TODAY), line: `value     today: ${DEMO_TODAY}${today ? ` (TRAMP_TODAY ${today})` : ""}` },
  ];
}

/** The needs that wait for a store with no table, grouped by store: the list contract-fix-v2 clears. */
export function waiting(needs: Need[]): string[] {
  const byStore = new Map<string, string[]>();
  for (const n of needs) if (n.from === "missing") byStore.set(n.store, [...(byStore.get(n.store) ?? []), `${n.step} ${n.id}`]);
  return [...byStore.entries()].map(([store, steps]) => `waits     ${store}: ${[...new Set(steps)].join(", ")}`);
}

/**
 * Version 1's own checks of its drawn numbers (server/seed/check), run on the seed:v2 database: the base keeps the
 * signed version 1 numbers (Camille's To do 6 items, €7,706.13; each centre's matched count). Camille's scope is
 * her linked entities, read from the loaded rows as version 1's seed reads it.
 */
/** Version 1 checks of its own record LISTS (who exists, which names), not of a drawn number: version 2's spec
 * people (Lucas Martin, Inès Dubois…) and counterparties (SD Worx) are in neither list by design. The chained
 * `npm run seed` (--after-v1) leaves them out, so it compares these lists too. */
const RECORD_LISTS = ["organisations, entity count and people", "members' centres", "names neither in contracts/examples"];

export async function checkV1Numbers(client: pg.Client, compareLists = false): Promise<V2Check[]> {
  const links = await client.query<{ entity_id: string }>("SELECT entity_id FROM person_entity WHERE person_id = 'per_camille1' ORDER BY entity_id");
  const checks = [
    ...(await checkRecords(client, DEMO_TODAY)),
    ...(await checkNumbers(client, links.rows.map((r) => r.entity_id), DEMO_TODAY)),
    ...(await checkChase(client, DEMO_TODAY)),
    ...(await checkMatching(client)),
  ];
  return checks.map((c) => {
    if (!compareLists && RECORD_LISTS.some((r) => c.name.startsWith(r))) return { ok: true, line: `v1 list   ${c.name}: not compared (version 2 adds people and names on purpose)` };
    return { ok: c.ok, line: c.ok ? `v1        ${c.name}: ${c.got}` : `FAIL      v1 ${c.name}: got ${c.got}, want ${c.want}` };
  });
}
