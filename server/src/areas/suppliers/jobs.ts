import type { JobContext } from "../../jobs/context.js";
import type { AreaJob } from "../../ports/v2/index.js";
import { contractReminders } from "./jobs/contract-reminders.js";
import { learnSeenAccounts } from "./jobs/learn-seen-accounts.js";

/**
 * The scheduled runs of the supplier part (server/src/jobs/index.ts loadAreaJobs): rule L1 after the bank reads
 * (every 15 minutes of the service clock) and the contract reminders once a day (SUP-45).
 */
export const jobs: Array<Omit<AreaJob<JobContext>, "area">> = [
  { name: "suppliers.learn-seen-accounts", cadence: { kind: "every_minutes", minutes: 15 }, run: async (ctx, time) => learnSeenAccounts(ctx, time) },
  { name: "suppliers.contract-reminders", cadence: { kind: "daily" }, run: async (ctx, time) => contractReminders(ctx, time) },
];
