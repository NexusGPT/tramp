import type { JobContext } from "../../jobs/context.js";
import type { AreaJob } from "../../ports/index.js";
import { handPrepared } from "./usecases/hand-prepared.js";
import { makeSeriesBills } from "./usecases/series.js";

/**
 * The daily jobs of paying bills:
 * - bills-pay.hand-prepared: a later-dated order goes to the bank on its date, its bill checked again first (BILL-59);
 * - bills-pay.series: each bill of a series is made SERIES_CREATE_DAYS_BEFORE days before its payment date (BILL-57).
 */
export const jobs: AreaJob<JobContext>[] = [
  { name: "bills-pay.hand-prepared", area: "bills-pay", cadence: { kind: "daily" }, run: handPrepared },
  { name: "bills-pay.series", area: "bills-pay", cadence: { kind: "daily" }, run: makeSeriesBills },
];
