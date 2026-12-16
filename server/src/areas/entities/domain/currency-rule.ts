import { ApiFailure } from "../../../ports/index.js";

/**
 * Rule 7 of multi-entity.md: "An amount in a currency the entity does not allow is refused." (ENT-17)
 * Every area that stores an amount on an entity calls it before the write; `name` is how screens name the entity.
 */
export function requireAllowedCurrency(entity: { name: string; allowedCurrencies: readonly string[] }, currency: string, field = "currency"): void {
  if (entity.allowedCurrencies.includes(currency)) return;
  throw new ApiFailure("invalid", `currency not allowed for ${entity.name}: ${currency} (allowed: ${entity.allowedCurrencies.join(", ")})`, {
    fields: [{ path: field, problem: `currency not allowed for ${entity.name}` }],
  });
}

/** Rule 6: the home currency cannot change once the entity holds an amount. */
export function requireHomeCurrencyFree(entity: { name: string; holdsAmounts: boolean; homeCurrency: string }, next: string): void {
  if (next === entity.homeCurrency || !entity.holdsAmounts) return;
  throw new ApiFailure("conflict", `the home currency of ${entity.name} cannot change: it already holds amounts in ${entity.homeCurrency}`);
}
