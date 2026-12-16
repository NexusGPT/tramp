import type { CoreDatabase } from "../../core/index.js";

/**
 * Does this database hold migration 0004's payment orders (subjects, parts, release state, payment_order_bill)? Every
 * database migrated from master does. Version 1's Pay tests build theirs from 0001 and 0002 only
 * (server/tests/api-payments.spec.ts): there Pay keeps version 1's single order. Asked once per pool.
 */
const known = new WeakMap<object, Promise<boolean>>();

export function ordersAreVersion2(db: CoreDatabase): Promise<boolean> {
  let answer = known.get(db.pool);
  if (answer === undefined) {
    answer = db.pool
      .query<{ has: boolean }>(
        "SELECT to_regclass('payment_order_bill') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'payment_order' AND column_name = 'release_state') AS has",
      )
      .then((r) => r.rows[0]?.has === true);
    answer.catch(() => known.delete(db.pool));
    known.set(db.pool, answer);
  }
  return answer;
}
