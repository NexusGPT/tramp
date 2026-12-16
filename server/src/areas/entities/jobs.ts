import type { JobContext } from "../../jobs/context.js";
import type { AreaJob } from "../../ports/v2/index.js";
import { runBuyerRouting } from "./jobs/buyer-routing.js";
import { runCrossEntityDuplicates } from "./jobs/cross-entity-duplicates.js";
import { runEcbRates } from "./jobs/ecb-rates.js";

/**
 * The scheduled runs of the entities area (server/src/jobs/index.ts loads this list; `area` is filled from the folder).
 * Each is safe to run twice. The rates job is checked hourly and asks the ECB only while the due day's rates are
 * missing (FX_RATE_JOB_TIME, 17:00 Europe/Brussels on working days).
 */
export const jobs: AreaJob<JobContext>[] = [
  { name: "entities.ecb_rates", area: "entities", cadence: { kind: "every_minutes", minutes: 60 }, run: runEcbRates },
  { name: "entities.buyer_routing", area: "entities", cadence: { kind: "every_minutes", minutes: 60 }, run: runBuyerRouting },
  { name: "entities.cross_entity_duplicates", area: "entities", cadence: { kind: "daily" }, run: runCrossEntityDuplicates },
];
