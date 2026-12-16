import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { countryRules } from "./country-store.js";
import type { CountryRuleView } from "./country-store.js";

/** GET /v1/country-rules (listCountryRules): the organisation's legal figures per country, each with its source. */
export async function listCountryRules(ctx: UseCaseContext): Promise<{ rules: CountryRuleView[] }> {
  return { rules: await countryRules(dbOf(ctx).pool, sessionOf(ctx).organisationId) };
}
