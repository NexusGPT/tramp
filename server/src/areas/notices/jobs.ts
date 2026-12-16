import type { JobContext } from "../../jobs/context.js";
import type { AreaJob } from "../../ports/v2/index.js";
import { attempt } from "./channels/deliver.js";
import { NOTICE_MAX_ATTEMPTS, NOTICE_RETRY_AFTER_MINUTES } from "./domain/constants.js";
import { retryable } from "./store/deliveries.js";
import { noticeById } from "./store/notices.js";
import { areaLinkEnv } from "./register.js";

/**
 * Delivery retries (section 8: "a scheduled job every minute, safe to run twice"): a failed or stranded queued
 * delivery is tried again at each run, at most NOTICE_MAX_ATTEMPTS times in all. The 1, 5 and 30 minute spacing of
 * NOTICE_RETRY_AFTER_MINUTES needs the time of the last attempt, which notice_delivery does not store (a store finding).
 * Digests (NOTE-08) and the monthly report (NOTE-09) are P2 and P3: not built in this part.
 */
export const jobs: AreaJob<JobContext>[] = [
  {
    name: "notices.retry",
    area: "notices",
    cadence: { kind: "every_minutes", minutes: NOTICE_RETRY_AFTER_MINUTES[0] ?? 1 },
    async run(ctx) {
      const due = await retryable(ctx.db.pool, { maxAttempts: NOTICE_MAX_ATTEMPTS, limit: 200 });
      let sent = 0;
      for (const d of due) {
        if (d.target === "none") continue;
        const n = await noticeById(ctx.db.pool, { organisationId: d.organisationId, id: d.noticeId });
        if (n === null) continue;
        if ((await attempt(ctx.db.pool, { ports: ctx.ports, env: areaLinkEnv(), log: (e, f) => ctx.log("warn", e, f) }, n, d)) === "sent") sent += 1;
      }
      return { tried: due.length, sent };
    },
  },
];
