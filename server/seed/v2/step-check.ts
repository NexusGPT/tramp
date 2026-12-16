import type pg from "pg";
import type { V2Check } from "./check.js";

/**
 * The read-back of what a journey's step loader made true, beyond its rows by id: the counts and states the
 * journey's screens show at its start (docs/JOURNEYS.md version 2). A journey with no loader has none.
 */
const one = async (client: pg.Client, sql: string, params: unknown[] = []): Promise<string> => {
  const res = await client.query(sql, params);
  return res.rows.map((r) => Object.values(r as Record<string, unknown>).join(" ")).join(", ");
};

/** Aurore's October outgoing payments: all, those matched (a sure or confirmed pair) or explained (closed by a reason). */
const OCTOBER = `FROM movement m WHERE m.entity_id = 'ent_aurore01' AND m.direction = 'out' AND m.date BETWEEN '2026-10-01' AND '2026-10-31'`;
const SETTLED = `(EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure', 'confirmed'))
  OR EXISTS (SELECT 1 FROM open_item o WHERE o.movement_id = m.id AND o.state = 'closed' AND o.closed_by = 'reason'))`;

export async function stepValues(client: pg.Client, journey: string): Promise<V2Check[]> {
  switch (journey) {
    case "EXP-1": {
      const v = await one(client, "SELECT m.amount_cents, m.counterparty, e.state FROM movement m JOIN expense e ON e.movement_id = m.id WHERE m.id = 'mv_bdp20261112'");
      return [{ ok: v === "8640 Brasserie du Parc to_complete", line: `value     EXP-1 Brasserie du Parc €86.40, its expense to complete: ${v}` }];
    }
    case "APP-1": {
      const v = await one(client, "SELECT m.amount_cents, e.state FROM movement m JOIN expense e ON e.movement_id = m.id WHERE m.id = 'mv_carref1113'");
      return [{ ok: v === "1840 to_complete", line: `value     APP-1 Carrefour Market €18.40, its expense to complete: ${v}` }];
    }
    case "AIC-4": {
      const v = await one(client, "SELECT m.amount_cents, p.state FROM movement m JOIN pair p ON p.movement_id = m.id WHERE m.id = 'mv_anth1102'");
      return [{ ok: v === "31240 sure", line: `value     AIC-4 Anthropic €312.40, matched: ${v}` }];
    }
    case "INV-2": {
      const v = await one(client, "SELECT direction, amount_cents FROM movement WHERE id IN ('mv_verh20261116', 'mv_dufour1116') ORDER BY amount_cents");
      return [{ ok: v === "in 60500, in 121000", line: `value     INV-2 money in €605.00 and €1,210.00: ${v}` }];
    }
    case "PUR-2": {
      const v = await one(client, "SELECT po.number, b.reference, b.stage FROM purchase_order po JOIN bill b ON b.reference = po.number WHERE po.id = 'pur_lumen0007'");
      return [{ ok: v === "LUM-PO-0007 LUM-PO-0007 to_check", line: `value     PUR-2 the bill quotes the purchase order: ${v}` }];
    }
    case "ENT-2": {
      const v = await one(client, "SELECT m.amount_cents, o.state FROM movement m JOIN open_item o ON o.movement_id = m.id WHERE m.id = 'mv_cloud20261103'");
      return [{ ok: v === "22238 waiting", line: `value     ENT-2 Cloudline €222.38, its open item waiting: ${v}` }];
    }
    case "EXT-1": {
      const v = await one(client, "SELECT m.amount_cents, o.state FROM movement m JOIN open_item o ON o.movement_id = m.id WHERE m.id = 'mv_bolaur1112'");
      return [{ ok: v === "6499 waiting", line: `value     EXT-1 Bol.com €64.99, its open item waiting: ${v}` }];
    }
    case "CLOSE-1": {
      const all = await one(client, `SELECT count(*) ${OCTOBER}`);
      const settled = await one(client, `SELECT count(*) ${OCTOBER} AND ${SETTLED}`);
      const left = await one(client, `SELECT m.id ${OCTOBER} AND NOT ${SETTLED} ORDER BY m.id`);
      return [
        { ok: all === "58", line: `value     CLOSE-1 Aurore's October outgoing payments: ${all} (58)` },
        { ok: settled === "57", line: `value     CLOSE-1 matched or explained: ${settled} (57)` },
        { ok: left === "mv_gn20261017", line: `value     CLOSE-1 the 1 left: ${left} (Garage Nordique)` },
      ];
    }
    case "BUD-2": {
      const v = await one(client, "SELECT policy_version_id FROM approval_flow WHERE id = 'aflw_dt2026118'");
      const actual = await one(client, "SELECT sum(m.amount_cents) FROM budget_link l JOIN movement m ON m.id = l.subject_id WHERE l.budget_line_id = 'bdl_aur6130' AND l.subject_type = 'movement'");
      return [
        { ok: v === "apv_aurbills2", line: `value     BUD-2 the Delvaux flow follows the 3-step policy version: ${v}` },
        { ok: actual === "48000", line: `value     BUD-2 Aurore / 6130 November actual before the bill: ${actual} cents (€480.00)` },
      ];
    }
    case "SYNC-2": {
      const v = await one(client, "SELECT count(*) FROM coding WHERE state = 'ready'");
      return [{ ok: v === "41", line: `value     SYNC-2 ready items: ${v} (41)` }];
    }
    default:
      return [];
  }
}
