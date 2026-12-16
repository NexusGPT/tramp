import type { JobContext } from "../../jobs/context.js";
import type { AreaJob } from "../../ports/v2/index.js";
import { MAIL_SEARCH_EVERY_MINUTES } from "./constants.js";
import { registerIntakeArea } from "./register.js";
import { readIntakeMail } from "./usecases/read-intake-mail.js";

registerIntakeArea();

/** The scheduled runs of the intake area, found by server/src/jobs/index.ts (loadAreaJobs). */
export const jobs: AreaJob<JobContext>[] = [
  { name: "intake.readMail", area: "intake", cadence: { kind: "every_minutes", minutes: MAIL_SEARCH_EVERY_MINUTES }, run: readIntakeMail },
];
