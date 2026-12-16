import type { AreaJob, AreaPorts } from "../../ports/index.js";
import type { JobContext } from "../../jobs/context.js";
import { cardPromptsDue } from "./adapters/card-prompts-pg.js";
import { CARD_PROMPT_DAYS, promptCardPayments } from "./usecases/prompt-card-payments.js";
import { releaseStaleDrafts } from "./adapters/capture-store-pg.js";
import { DRAFT_RELEASE_MINUTES } from "./domain/capture.js";
import { areaPort } from "../../ports/index.js";

/**
 * The scheduled runs of mobile-home (server/src/jobs/index.ts loads this file by glob): the card prompt, and the
 * give-back of a pay-back draft a stopped service left behind. The card prompt runs every
 * 5 minutes, after the bank reads; with no notice port yet (svc-notices not landed) it answers "notices not built"
 * and sends nothing, and the runner logs the run as done with that outcome.
 */
export const jobs: AreaJob<JobContext>[] = [
  {
    name: "mobile-home.card-prompts",
    area: "mobile-home",
    cadence: { kind: "every_minutes", minutes: 5 },
    run: async (ctx, time) => {
      let notices: AreaPorts["notices"];
      try {
        notices = areaPort("notices");
      } catch {
        return { skipped: "the notices port of svc-notices is not built yet" };
      }
      const due = await cardPromptsDue(ctx.db, { today: time.today, days: CARD_PROMPT_DAYS });
      return promptCardPayments(due, notices, (msg, facts) => ctx.log("error", msg, facts));
    },
  },
  {
    // a capture left drafting a pay-back by a stopped service is given back after DRAFT_RELEASE_MINUTES, even if nobody taps it
    name: "mobile-home.release-stale-drafts",
    area: "mobile-home",
    cadence: { kind: "every_minutes", minutes: 5 },
    run: async (ctx) => {
      const released = await releaseStaleDrafts(ctx.db, { id: null, minutes: DRAFT_RELEASE_MINUTES });
      for (const id of released) ctx.log("info", "capture.draft_released", { captureId: id });
      return { released: released.length };
    },
  },
];
