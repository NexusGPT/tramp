import { IsoDate } from "@tramp/contracts";
import type pg from "pg";
import { z } from "zod";

type Db = Pick<pg.Pool, "query"> | pg.PoolClient;

/** A legal figure is a setting with its source and the date it was checked (rule 15). */
export const Share = z.object({ basisPoints: z.number().int().min(0).max(10000), source: z.string().min(1), checkedOn: IsoDate });
export const RuleCode = z.object({ code: z.string().min(1).max(60), source: z.string().min(1), checkedOn: IsoDate });

export interface CountryRuleView {
  id: string;
  country: string;
  kilometreTableId: string | null;
  allowanceTableId: string | null;
  vatInvoiceRules: Array<z.infer<typeof RuleCode>>;
  /** Expense kind → its recoverable VAT share in basis points (10000 = 100%), with source and checked date. */
  recoverableShare: Record<string, z.infer<typeof Share>>;
}

const Row = z.object({
  id: z.string(),
  country: z.string(),
  kilometre_table_id: z.string().nullable(),
  allowance_table_id: z.string().nullable(),
  vat_invoice_rules: z.array(RuleCode),
  recoverable_share: z.record(z.string(), Share),
});

function toView(raw: unknown): CountryRuleView {
  const r = Row.parse(raw);
  return {
    id: r.id, country: r.country, kilometreTableId: r.kilometre_table_id, allowanceTableId: r.allowance_table_id,
    vatInvoiceRules: r.vat_invoice_rules, recoverableShare: r.recoverable_share,
  };
}

const SELECT = `SELECT id, country, kilometre_table_id, allowance_table_id, vat_invoice_rules, recoverable_share FROM country_rule`;

export async function countryRules(db: Db, organisationId: string): Promise<CountryRuleView[]> {
  const r = await db.query(`${SELECT} WHERE organisation_id = $1 ORDER BY country, id`, [organisationId]);
  return r.rows.map(toView);
}

/** The organisation's rule of one country, or null: nothing is filled from a default in the code (ENT-HR-15). */
export async function countryRule(db: Db, organisationId: string, country: string, lock = false): Promise<CountryRuleView | null> {
  const r = await db.query(`${SELECT} WHERE organisation_id = $1 AND country = $2 ORDER BY id LIMIT 1${lock ? " FOR UPDATE" : ""}`, [organisationId, country]);
  return r.rows[0] === undefined ? null : toView(r.rows[0]);
}
