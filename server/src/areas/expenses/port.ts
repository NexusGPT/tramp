import { ReadValues } from "@tramp/contracts";
import type { CoreDatabase } from "../../core/database.js";
import { withTransaction } from "../../core/index.js";
import type { Session } from "../../ports/index.js";
import type { AreaPorts } from "../../ports/v2/index.js";
import { registerAreaPort } from "../../ports/v2/index.js";
import { matchReceipt } from "./matching.js";
import { pairDocument } from "./receipts.js";
import { requirementsOf, saveRequirements } from "./requirements.js";
import { findExpense } from "./load.js";

type MatchInput = Parameters<AreaPorts["expenses"]["match"]>[0];
export interface DetachInput { session: Session; captureId: string; documentId: string; expenseId: string }

/**
 * The `expenses` port this part owns (server/src/ports/v2 AreaPorts, used by svc-mobile-home's captures):
 * - match (EXP-02): the person's OWN open card payment a captured receipt belongs to, or null. With a documentId, the
 *   document is paired with that payment. A retry of the same capture answers the same expense and pairs nothing more.
 *   Another person's payment is never answered (EXP-H3: the phone learns nothing of it).
 * - detach (the capture's undo): takes the document off the person's own expense; a second call changes nothing.
 *   A signed declaration never leaves (EXP-H10). Its type is not in AreaPorts yet (asked of core-seams-v2).
 */
export function expensesPort(db: CoreDatabase): AreaPorts["expenses"] & { detach(input: DetachInput): Promise<{ detached: boolean }> } {
  return {
    match: async ({ session, documentId, amount, date, merchant }: MatchInput) => {
      if (documentId !== null) {
        const before = await db.pool.query<{ id: string; movementId: string }>(
          `SELECT e.id, e.movement_id AS "movementId" FROM pair p JOIN expense e ON e.movement_id = p.movement_id
           WHERE p.document_id = $1 AND p.state <> 'rejected' AND e.organisation_id = $2 AND e.spender_person_id = $3 LIMIT 1`,
          [documentId, session.organisationId, session.personId],
        );
        const same = before.rows[0];
        if (same !== undefined) return { expenseId: same.id, movementId: same.movementId };
      }
      const read = ReadValues.parse({ supplier: merchant, invoiceNumber: null, total: amount, vat: null, date, dueOn: null, reference: null, iban: null, confidence: { supplier: 1, total: 1, date: 1, reference: 0 } });
      const found = await matchReceipt(db.pool, session, read, { ownOnly: true });
      if (found === null) return null;
      const x = found.expense;
      if (documentId !== null) {
        await withTransaction(db, async (c) => {
          await c.query(`SELECT pg_advisory_xact_lock(hashtext('expense-pair:' || $1))`, [x.movementId]);
          await pairDocument(c, x, documentId, session.personId, new Date().toISOString());
          await saveRequirements(c, x, await requirementsOf(c, x));
        });
      }
      return { expenseId: x.id, movementId: x.movementId };
    },
    detach: async ({ session, documentId, expenseId }: DetachInput) => {
      return withTransaction(db, async (c) => {
        const x = await findExpense(c, session, expenseId);
        if (x === null || x.spenderPersonId !== session.personId) return { detached: false };
        const declared = await c.query(`SELECT 1 FROM declaration WHERE document_id = $1 AND organisation_id = $2`, [documentId, x.organisationId]);
        if (declared.rows.length > 0) return { detached: false };
        const r = await c.query(`DELETE FROM pair WHERE movement_id = $1 AND document_id = $2 AND entity_id = $3`, [x.movementId, documentId, x.entityId]);
        if ((r.rowCount ?? 0) > 0) await saveRequirements(c, x, await requirementsOf(c, x));
        return { detached: (r.rowCount ?? 0) > 0 };
      });
    },
  };
}

/** The database of the app built last (a process may build several apps: tests); the port reads it at each call. */
let current: CoreDatabase | null = null;
let registered = false;
const live = (): CoreDatabase => {
  if (current === null) throw new Error("the expenses port has no database: the service was built without TRAMP_DATABASE_URL");
  return current;
};

/** Registers the port once per process; each app build points it at that app's database (the route file calls it). */
export function registerExpensesPort(db: CoreDatabase | null): void {
  current = db;
  if (registered) return;
  registered = true;
  const port: ReturnType<typeof expensesPort> = {
    match: (input) => expensesPort(live()).match(input),
    detach: (input) => expensesPort(live()).detach(input),
  };
  registerAreaPort("expenses", port);
}
