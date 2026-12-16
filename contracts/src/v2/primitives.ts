import { z } from "zod";
import { Email, Iban, IsoDate, IsoDateTime, IsoMonth, OrganisationId, PersonId, EntityId, ID_BODY } from "../primitives.js";

/**
 * Shared shapes of the version 2 records (docs/CONTRACT-V2.md "Records").
 * Ids keep the version 1 rule: '<prefix>_' then 6 to 40 lowercase letters or digits (docs/CONTRACT.md "## Ids").
 */
export { Email, Iban, IsoDate, IsoDateTime, IsoMonth, OrganisationId, PersonId, EntityId };

/** An id of the store with this prefix. The prefix table of version 2 is V2_ID_PREFIX (records.ts). */
export function idOf(prefix: string) {
  return z
    .string()
    .regex(new RegExp(`^${prefix}_${ID_BODY}$`))
    .describe(`Id of a '${prefix}_' record: '${prefix}_' then 6 to 40 lowercase letters or digits.`);
}

/** An id of any store (a polymorphic subject: subject_type names the store). */
export const AnyId = z
  .string()
  .regex(new RegExp(`^[a-z][a-z0-9]{0,7}_${ID_BODY}$`))
  .describe("Id of a record of any store: '<prefix>_' then 6 to 40 lowercase letters or digits.");

/** An ISO week, 2026-W47. */
export const IsoWeek = z
  .string()
  .regex(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/)
  .describe("ISO 8601 week YYYY-Www.");

/** Any JSON value: the jsonb columns whose inner shape the owning area freezes in its own request schemas. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export const JsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(JsonValue), z.record(z.string(), JsonValue)]),
);

export { CURRENCY_MINOR_UNITS, CURRENCY_LIST } from "../currency-units.js";
import { CURRENCY_LIST } from "../currency-units.js";
export type CurrencyCode = (typeof CURRENCY_LIST)[number];
export const CurrencyCode = z.enum(CURRENCY_LIST).describe("ISO 4217 code, three capitals, from tramp's currency list.");
