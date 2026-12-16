import type { JobContext } from "../../jobs/context.js";
import type { AreaJob } from "../../ports/index.js";
import { runDueSteps } from "./usecases/after-commit.js";
import { moveDelegations } from "./usecases/delegation-days.js";

/**
 * The jobs of the approvals part (found by glob, server/src/jobs/index.ts). approvals.after-commit runs every
 * subject step still due after its decision committed (a process stopped before it ran, or a failure), each at most
 * once to success (usecases/after-commit.ts). approvals.delegations ends a delegation past its end date and starts
 * one whose start date has come (usecases/delegation-days.ts).
 */
export const jobs: AreaJob<JobContext>[] = [
  {
    name: "approvals.after-commit",
    area: "approvals",
    cadence: { kind: "every_minutes", minutes: 1 },
    run: async (ctx, time) => {
      const done = await runDueSteps(ctx.db, time.now);
      ctx.log("info", "approvals.after-commit", { done });
      return { done };
    },
  },
  {
    name: "approvals.delegations",
    area: "approvals",
    cadence: { kind: "every_minutes", minutes: 60 },
    run: async (ctx, time) => {
      const moved = await moveDelegations(ctx.db.pool, time.today);
      ctx.log("info", "approvals.delegations", moved);
      return moved;
    },
  },
];
