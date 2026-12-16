import { IsoDate, V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { idWith, invalidField, parseInput } from "../input.js";
import { countryRule } from "./country-store.js";
import type { CountryRuleView } from "./country-store.js";

const Sourced = { source: z.string().trim().min(1).max(300).optional(), checkedOn: IsoDate.optional() };
const Body = z
  .object({
    kilometreTableId: V2.AnyId.nullable().optional(),
    allowanceTableId: V2.AnyId.nullable().optional(),
    vatInvoiceRules: z.array(z.object({ code: z.string().min(1).max(60), ...Sourced }).strict()).max(40).optional(),
    recoverableShares: z.array(z.object({ category: z.string().min(1).max(60), basisPoints: z.number().int().min(0).max(10000), ...Sourced }).strict()).max(60).optional(),
  })
  .strict();

/**
 * PUT /v1/country-rules/{country} (putCountryRules): the organisation's legal figures of one country (5.9). Rule 15:
 * every figure carries its source and checked date. A figure typed with neither has the person as its source and
 * today as its date; one with a source and no date, or the reverse, is refused naming it. The parts given replace
 * the stored ones; the others stay. One rule per country and organisation (the organisation row is locked).
 */
export async function putCountryRules(ctx: UseCaseContext, countryParam: string, body: unknown): Promise<CountryRuleView> {
  const country = countryParam.toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw invalidField("country", "ISO 3166 alpha-2, e.g. BE");
  const b = parseInput(Body, body);
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const sourced = (path: string, v: { source?: string | undefined; checkedOn?: string | undefined }) => {
    if ((v.source === undefined) !== (v.checkedOn === undefined)) throw invalidField(path, "a legal figure carries both its source and the date it was checked");
    return { source: v.source ?? `set by ${session.personId} on ${ctx.ports.clock.today()}`, checkedOn: v.checkedOn ?? ctx.ports.clock.today() };
  };
  const rules = b.vatInvoiceRules?.map((r, i) => ({ code: r.code, ...sourced(`vatInvoiceRules.${i}`, r) }));
  const shares = b.recoverableShares && Object.fromEntries(b.recoverableShares.map((s, i) => [s.category, { basisPoints: s.basisPoints, ...sourced(`recoverableShares.${i}`, s) }]));
  return withTransaction(db, async (client) => {
    await client.query(`SELECT id FROM organisation WHERE id = $1 FOR UPDATE`, [session.organisationId]);
    const current = await countryRule(client, session.organisationId, country, true);
    const next = {
      kilometre: b.kilometreTableId !== undefined ? b.kilometreTableId : (current?.kilometreTableId ?? null),
      allowance: b.allowanceTableId !== undefined ? b.allowanceTableId : (current?.allowanceTableId ?? null),
      rules: JSON.stringify(rules ?? current?.vatInvoiceRules ?? []),
      shares: JSON.stringify({ ...(current?.recoverableShare ?? {}), ...(shares ?? {}) }),
    };
    if (current === null) {
      await client.query(
        `INSERT INTO country_rule (id, organisation_id, country, kilometre_table_id, allowance_table_id, vat_invoice_rules, recoverable_share) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
        [idWith("cty"), session.organisationId, country, next.kilometre, next.allowance, next.rules, next.shares],
      );
    } else {
      await client.query(
        `UPDATE country_rule SET kilometre_table_id = $3, allowance_table_id = $4, vat_invoice_rules = $5::jsonb, recoverable_share = $6::jsonb WHERE id = $1 AND organisation_id = $2`,
        [current.id, session.organisationId, next.kilometre, next.allowance, next.rules, next.shares],
      );
    }
    const stored = await countryRule(client, session.organisationId, country);
    if (stored === null) throw new Error("the country rule just written is not found");
    return stored;
  });
}
