import { UNUSUAL_AMOUNT_HISTORY } from "../constants.js";
import { scanBill } from "../domain/alerts.js";
import type { AlertFound } from "../domain/alerts.js";
import type { Sql } from "../store.js";
import { newV2Id } from "../store.js";

/**
 * BILL-72: runs the scan when a bill's supplier is set and writes one `bill_alert` per finding. The known accounts
 * are the supplier's `known_ibans` (version 1) and its `supplier_bank_account` rows in state known or approved. An alert of the
 * same kind still open on the bill is not written twice.
 */
export async function scanAndStore(sql: Sql, f: { organisationId: string; billId: string; supplierId: string; iban: string | null; totalCents: number | null; readName: string | null }): Promise<AlertFound[]> {
  const supplier = (await sql<{ name: string; known_ibans: string[] }>(`SELECT name, known_ibans FROM supplier WHERE id = $1 AND organisation_id = $2`, [f.supplierId, f.organisationId]))[0];
  if (supplier === undefined) return [];
  // A `pending` account (read on a bill, never approved) or an `archived` one is not known (vendors.md:301).
  const accounts = await sql<{ iban: string }>(`SELECT iban FROM supplier_bank_account WHERE supplier_id = $1 AND state IN ('known', 'approved')`, [f.supplierId]);
  const previous = await sql<{ cents: string }>(
    `SELECT total_cents::text AS cents FROM bill WHERE supplier_id = $1 AND id <> $2 AND total_cents IS NOT NULL ORDER BY created_at DESC LIMIT $3`,
    [f.supplierId, f.billId, UNUSUAL_AMOUNT_HISTORY],
  );
  const found = scanBill({
    iban: f.iban, knownIbans: [...supplier.known_ibans, ...accounts.map((a) => a.iban)], totalCents: f.totalCents,
    previousTotals: previous.map((p) => Number(p.cents)), supplierName: supplier.name, readName: f.readName,
  });
  const open = new Set((await sql<{ kind: string }>(`SELECT kind FROM bill_alert WHERE bill_id = $1 AND dismissed_at IS NULL`, [f.billId])).map((r) => r.kind));
  for (const a of found.filter((x) => !open.has(x.kind))) {
    await sql(`INSERT INTO bill_alert (id, organisation_id, bill_id, kind, severity, detail) VALUES ($1, $2, $3, $4, $5, $6)`, [newV2Id("bla"), f.organisationId, f.billId, a.kind, a.severity, a.detail]);
  }
  return found;
}

/** The scan of one stored bill, for every path that writes its IBAN or supplier (import, copy, move, correction). */
export async function scanBillRow(sql: Sql, organisationId: string, billId: string): Promise<AlertFound[]> {
  const b = (await sql<{ supplier_id: string | null; iban: string | null; total_cents: string | null }>(`SELECT supplier_id, iban, total_cents::text AS total_cents FROM bill WHERE id = $1`, [billId]))[0];
  if (b === undefined || b.supplier_id === null) return [];
  return scanAndStore(sql, { organisationId, billId, supplierId: b.supplier_id, iban: b.iban, totalCents: b.total_cents === null ? null : Number(b.total_cents), readName: null });
}
