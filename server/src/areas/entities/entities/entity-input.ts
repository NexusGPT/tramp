import { EntityId, V2 } from "@tramp/contracts";
import { z } from "zod";
import { vatNumberProblem } from "../domain/vat-number.js";
import { invalidField } from "../input.js";

/** The 5.2 Details fields a person may write (updateEntity; an import row writes the same). is_primary is not one. */
export const EntityDetails = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    legalName: z.string().trim().min(1).max(160).optional(),
    tradeName: z.string().trim().max(120).nullable().optional(),
    description: z.string().trim().max(500).nullable().optional(),
    country: z.string().regex(/^[A-Z]{2}$/, "ISO 3166 alpha-2, e.g. BE").optional(),
    enterpriseNumber: z.string().trim().max(40).nullable().optional(),
    vatNumber: z.string().trim().max(40).nullable().optional(),
    address: z.object({ street: z.string().min(1), postcode: z.string().min(1), city: z.string().min(1) }).strict().nullable().optional(),
    yearFounded: z.number().int().min(1800).max(2100).nullable().optional(),
    website: z.url().nullable().optional(),
    parentEntityId: EntityId.nullable().optional(),
    ownership: z.enum(["parent", "subsidiary", "sister", "branch"]).nullable().optional(),
    homeCurrency: V2.CurrencyCode.optional(),
    allowedCurrencies: z.array(V2.CurrencyCode).min(1).max(40).optional(),
  })
  .strict();
export type EntityDetails = z.infer<typeof EntityDetails>;

/**
 * The checks a shape cannot make: the VAT number's check number (ENT-02), the Belgian enterprise number (the same
 * modulo 97 on its 10 digits), and allowed currencies that hold the home currency. Each refusal names its field.
 */
export function checkDetails(d: EntityDetails, current: { country: string; homeCurrency: string; allowedCurrencies: readonly string[] }): void {
  if (d.vatNumber) {
    const problem = vatNumberProblem(d.vatNumber);
    if (problem !== null) throw invalidField("vatNumber", problem);
  }
  const country = d.country ?? current.country;
  if (d.enterpriseNumber && country === "BE") {
    const problem = vatNumberProblem(`BE${d.enterpriseNumber.replace(/[\s.\-]/g, "")}`);
    if (problem !== null) throw invalidField("enterpriseNumber", problem.replace("VAT", "enterprise"));
  }
  const home = d.homeCurrency ?? current.homeCurrency;
  const allowed = d.allowedCurrencies ?? current.allowedCurrencies;
  if (!allowed.includes(home)) throw invalidField("allowedCurrencies", `the allowed currencies always hold the home currency ${home}`);
}
