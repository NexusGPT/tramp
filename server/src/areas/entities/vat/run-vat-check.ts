import { V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { countryRule } from "../country/country-store.js";
import { readEntity } from "../entities/entity-read.js";
import { idWith } from "../input.js";
import { recoverableOf, writeVatCheck } from "./vat-store.js";
import { VatCheck } from "../records.js";

const Read = z
  .object({ vat: V2.Money.nullable().optional(), category: z.string().nullable().optional(), expenseKind: z.string().nullable().optional() })
  .catchall(z.unknown());

/** What each written rule code reads from the document (multi-entity.md 5.9 vat_invoice_rules). */
const READS: Record<string, string[]> = {
  seller_vat_number: ["seller_vat_number", "sellerVatNumber"],
  buyer_vat_number: ["buyer_vat_number", "buyerVatNumber"],
  invoice_number: ["invoiceNumber"],
  date: ["date"],
  vat_amount: ["vat"],
  supplier: ["supplier"],
};

export interface VatCheckAnswer extends VatCheck {
  /** What a person must set before the check can state a figure (rule 15: never a default from the code). */
  asks: string[];
}

/**
 * POST /v1/documents/{documentId}/vat-check (runVatCheck, rules 15 and 16 as ruled in multi-entity.md): the written
 * rules of the entity's country run without an AI key (source "rule"). Each rule says whether the document carries
 * what it needs; the recoverable figure is stated only from a VAT amount read or typed AND the organisation's share
 * for the document's expense kind, set with its source. Anything missing becomes an `ask` and no figure.
 */
export async function runVatCheck(ctx: UseCaseContext, documentId: string): Promise<VatCheckAnswer> {
  const session = sessionOf(ctx);
  const pool = dbOf(ctx).pool;
  const doc = await pool.query<{ entity_id: string; read: unknown }>(
    `SELECT entity_id, read FROM document WHERE id = $1 AND entity_id = ANY($2::text[])`, [documentId, session.entityIds],
  );
  const row = doc.rows[0];
  if (row === undefined) throw notFound();
  const read = Read.parse(row.read ?? {});
  const entity = await readEntity(pool, session, row.entity_id);
  const rule = await countryRule(pool, session.organisationId, entity.country);
  const rules = (rule?.vatInvoiceRules ?? []).map((r) => {
    const keys = READS[r.code];
    if (keys === undefined) return { code: r.code, passed: false, note: "this rule is not checked automatically: a person checks it" };
    const found = keys.some((k) => read[k] !== undefined && read[k] !== null && read[k] !== "");
    return { code: r.code, passed: found, note: found ? `read from the document (rule source: ${r.source}, checked ${r.checkedOn})` : "not read on the document" };
  });
  const vat = read.vat ?? null;
  const category = read.category ?? read.expenseKind ?? null;
  const shares = rule?.recoverableShare ?? {};
  const share = category === null ? undefined : shares[category];
  const asks: string[] = [];
  if (Object.keys(shares).length === 0) asks.push(`set the recoverable share for ${entity.country}`);
  else if (category === null) asks.push("pick the expense kind of this document");
  else if (share === undefined) asks.push(`set the recoverable share for ${entity.country} (${category})`);
  if (vat === null) asks.push("type the VAT amount: it is not read on the document");
  if (rule === null || rule.vatInvoiceRules.length === 0) asks.push(`set the VAT invoice rules for ${entity.country}`);
  const check = VatCheck.parse({
    id: idWith("vck"), organisationId: session.organisationId, entityId: row.entity_id, documentId, country: entity.country, rules,
    vat, recoverable: vat !== null && share !== undefined ? recoverableOf(vat, share.basisPoints) : null, source: "rule", confidence: null, decidedBy: null,
  });
  await writeVatCheck(pool, check);
  return { ...check, asks };
}
