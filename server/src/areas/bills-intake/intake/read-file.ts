import { readEInvoice } from "../../../adapters/einvoice/index.js";
import type { Ports } from "../../../ports/index.js";
import { NEEDS_AI_KEY, READ_CONFIDENCE_LINE } from "../constants.js";
import { ibanValid, structuredReferenceValid, totalsAgree } from "../domain/checks.js";
import type { Sql } from "../store.js";
import type { BillFile, BillReading } from "./types.js";

/**
 * The reader of BILL-11 (bill-pay.md section 7): layer 2 parses an e-invoice exactly and calls no engine; layer 3 asks
 * the reader port, and only when the organisation's AI key works (ai_setting.key_state `works`, ai-agents.md); with no
 * key, the file opens as an empty draft "needs an AI key" (BILL-22). Three checks run on every proposal.
 */
export async function readBillFile(sql: Sql, ports: Ports, organisationId: string, file: BillFile): Promise<BillReading> {
  const e = readEInvoice(file);
  if (e !== null) {
    const exact = Object.fromEntries(["supplier", "number", "issuedOn", "dueOn", "total", "vat", "iban", "reference"].map((k) => [k, 100]));
    return withChecks({ layer: "e_invoice", engine: e.format, supplierName: e.supplierName, number: e.number, issuedOn: e.issuedOn, dueOn: e.dueOn, totalCents: e.totalCents, vatCents: e.vatCents, currency: e.currency, iban: e.iban, reference: e.reference, lines: e.lines, confidence: exact, toCheck: [], note: null });
  }
  if (!(await aiKeyWorks(sql, organisationId))) return emptyReading("none", NEEDS_AI_KEY);
  const v = await ports.reader.read({ kind: "bill", bytes: file.bytes, contentType: file.contentType, fileName: file.fileName });
  const pct = (x: number) => Math.round(x * 100);
  const least = Math.min(v.confidence.supplier, v.confidence.total, v.confidence.date, v.confidence.reference);
  const confidence: Record<string, number> = {
    supplier: pct(v.confidence.supplier), number: pct(least), issuedOn: pct(v.confidence.date), dueOn: pct(v.confidence.date),
    total: pct(v.confidence.total), vat: pct(v.confidence.total), iban: pct(least), reference: pct(v.confidence.reference),
  };
  return withChecks({
    layer: "engine", engine: ports.reader.describe().state, supplierName: v.supplier, number: v.invoiceNumber, issuedOn: v.date, dueOn: v.dueOn,
    totalCents: v.total?.cents ?? null, vatCents: v.vat?.cents ?? null, currency: v.total?.currency ?? "EUR", iban: v.iban, reference: v.reference,
    lines: [], confidence, toCheck: [], note: null,
  });
}

export function emptyReading(layer: "none" | "engine", note: string | null): BillReading {
  return { layer, engine: null, supplierName: null, number: null, issuedOn: null, dueOn: null, totalCents: null, vatCents: null, currency: "EUR", iban: null, reference: null, lines: [], confidence: {}, toCheck: [], note };
}

/** Nothing at all was read (layer 3): the file is unreadable. */
export function readNothing(r: BillReading): boolean {
  return r.layer === "engine" && [r.supplierName, r.number, r.totalCents, r.issuedOn, r.iban].every((v) => v === null);
}

async function aiKeyWorks(sql: Sql, organisationId: string): Promise<boolean> {
  const rows = await sql<{ key_state: string }>(`SELECT key_state FROM ai_setting WHERE organisation_id = $1`, [organisationId]);
  return rows.some((r) => r.key_state === "works");
}

/** The three checks, then the confidence line: every field read under it or failing a check goes to the person. */
function withChecks(r: BillReading): BillReading {
  const failed = new Set<string>();
  if (r.iban !== null && !ibanValid(r.iban)) failed.add("iban");
  if (r.reference !== null && !structuredReferenceValid(r.reference)) failed.add("reference");
  if (!totalsAgree(r.lines.map((l) => l.amountCents), r.vatCents, r.totalCents)) failed.add("total");
  const present: Record<string, unknown> = { supplier: r.supplierName, number: r.number, issuedOn: r.issuedOn, dueOn: r.dueOn, total: r.totalCents, vat: r.vatCents, iban: r.iban, reference: r.reference };
  for (const [field, value] of Object.entries(present)) {
    if (value !== null && (r.confidence[field] ?? 0) < READ_CONFIDENCE_LINE) failed.add(field);
  }
  return { ...r, toCheck: [...failed].sort() };
}
