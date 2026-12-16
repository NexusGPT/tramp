/**
 * The one door from this part to version 1's bill approval (server/src/domain/approval and the bill use cases):
 * imported, never edited. A bill's approval rows, stages, warnings and its chain stay version 1's.
 */
export { chainOf, isApproverFor, modeOf, whyNotYou, decideApprove, decideReject, chainInputFor, sameWarnings, billOf } from "../../../domain/approval/index.js";
export type { ChainInput, BillContext, BillRowDb } from "../../../domain/approval/index.js";
export { organisationPeople as organisationPeopleOf } from "../../../domain/approval/chain.js";
export { BILL_SELECT, loadBillContext, sqlOf, warningsFor } from "../../../usecases/list-bills.js";
export { scopedBill } from "../../../usecases/get-bill.js";
export { thresholdTotal } from "../../../domain/approval/steps.js";

import pg from "pg";
import type { Q } from "../domain/subjects.js";
/**
 * Version 1's `sql` helper over a pool or a transaction client. On a client it sends one query at a time: version 1's
 * loadBillContext sends its reads at once (Promise.all), and overlapping queries on one client are deprecated in pg 8
 * and refused in pg 9 (svc-bills-pay's log, round 7). On a pool each query takes its own connection.
 */
export function sqlOn(q: Q) {
  if (q instanceof pg.Pool) return async <R extends pg.QueryResultRow>(text: string, values: unknown[]): Promise<R[]> => (await q.query<R>(text, values)).rows;
  let last: Promise<unknown> = Promise.resolve();
  return <R extends pg.QueryResultRow>(text: string, values: unknown[]): Promise<R[]> => {
    const run = last.then(() => q.query<R>(text, values)).then((r) => r.rows);
    last = run.catch(() => undefined);
    return run;
  };
}
