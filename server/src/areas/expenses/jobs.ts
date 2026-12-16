import type { JobContext } from "../../jobs/context.js";
import type { AreaJob } from "../../ports/v2/index.js";
import { aiClearLowRisk } from "./jobs/ai-clear.js";
import { aiFillMemos } from "./jobs/ai-fill.js";
import { cardExpenses } from "./jobs/card-expenses.js";
import { oneRunAtATime } from "./jobs/one-run.js";
import { remindOpenExpenses } from "./jobs/reminders.js";
import { matchRepayments } from "./jobs/repayments.js";

/**
 * The scheduled runs of expenses.md (found by server/src/jobs/index.ts loadAreaJobs). Order inside one tick: the card
 * movements become expenses first, then repayments close, the AI fills and clears, and the reminders go last so a
 * fresh expense gets one notice, never two. Each job runs once at a time across copies (jobs/one-run.ts).
 */
export const jobs: Array<Omit<AreaJob<JobContext>, "area">> = [
  { name: "expenses.cards", cadence: { kind: "every_minutes", minutes: 15 }, run: (ctx, time) => oneRunAtATime(ctx, "expenses.cards", () => cardExpenses(ctx, time)) },
  { name: "expenses.repayments", cadence: { kind: "every_minutes", minutes: 15 }, run: (ctx, time) => oneRunAtATime(ctx, "expenses.repayments", () => matchRepayments(ctx, time)) },
  { name: "expenses.ai_fill", cadence: { kind: "every_minutes", minutes: 15 }, run: (ctx, time) => oneRunAtATime(ctx, "expenses.ai_fill", () => aiFillMemos(ctx, time)) },
  { name: "expenses.ai_clear", cadence: { kind: "every_minutes", minutes: 60 }, run: (ctx, time) => oneRunAtATime(ctx, "expenses.ai_clear", () => aiClearLowRisk(ctx, time)) },
  { name: "expenses.reminders", cadence: { kind: "daily" }, run: (ctx, time) => oneRunAtATime(ctx, "expenses.reminders", () => remindOpenExpenses(ctx, time)) },
];
