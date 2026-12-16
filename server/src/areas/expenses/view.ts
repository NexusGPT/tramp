import { ReadValues, V2 } from "@tramp/contracts";
import { ApiFailure } from "../../ports/index.js";
import { checksOf } from "./checks.js";
import { CAMERA_ROLL_WINDOW_DAYS } from "./constants.js";
import type { Db } from "./db.js";
import { addDays } from "./db.js";
import type { ExpenseFacts } from "./load.js";
import { euroOfPayment, originalOf, paymentOf } from "./money.js";
import { checkOf } from "./receipts.js";
import { missingOf, requirementsOf } from "./requirements.js";


/** The record part of an expense, exactly the contract's `expense` (contracts/src/v2/expenses.ts): checked here. */
export function expenseRecord(x: ExpenseFacts): V2.Expense {
  const record = {
    id: x.id, organisationId: x.organisationId, entityId: x.entityId, movementId: x.movementId, spenderPersonId: x.spenderPersonId,
    bankCardId: x.bankCardId, spendLimitId: x.spendLimitId, budgetLineId: x.budgetLineId, memo: x.memo, memoSource: x.memoSource,
    state: x.state, verdict: x.verdict, clearedByAi: x.clearedByAi, submittedAt: x.submittedAt, syncedAt: x.syncedAt, changedAfterSync: x.changedAfterSync,
  };
  const r = V2.Expense.safeParse(record);
  if (!r.success) throw new ApiFailure("internal", `expense ${x.id} does not fit the contract: ${JSON.stringify(r.error.issues).slice(0, 300)}`);
  return r.data;
}

/**
 * The payment behind the expense, as the lists and the page show it: its amount in the account's currency, the bank's
 * original amount when the card paid in another currency, and, when the account is not in euros, the euro value the
 * policy reads in one of two clear states: `converted` (the euro amount and its ECB rate date) or `no_rate` (no rate
 * is known for the payment's currency and date: no euro amount is shown, never the payment's own cents as euros, and
 * the policy's lines judge it on the careful side, rule-eval.ts).
 */
export async function movementOf(x: ExpenseFacts) {
  if (x.amountCurrency === "EUR") return { ...movementBase(x), euro: null };
  const euro = await euroOfPayment(x);
  return {
    ...movementBase(x),
    euro: euro === null
      ? { state: "no_rate" as const, amount: null, converted: false, rateDate: null }
      : { state: "converted" as const, amount: { cents: euro.cents, currency: "EUR" }, converted: true, rateDate: euro.rateDate },
  };
}
const movementBase = (x: ExpenseFacts) => ({ id: x.movementId, date: x.date, amount: paymentOf(x), original: originalOf(x), counterparty: x.counterparty, reference: x.reference });

/** The receipts paired with the expense's movement, each with its check (EXP-10). */
async function receiptsOf(db: Db, x: ExpenseFacts): Promise<unknown[]> {
  const r = await db.query<{ id: string; fileName: string; source: string; read: unknown }>(
    `SELECT d.id, d.file_name AS "fileName", d.source, d.read FROM pair p JOIN document d ON d.id = p.document_id
     WHERE p.movement_id = $1 AND p.entity_id = $2 AND p.state <> 'rejected' ORDER BY d.created_at, d.id`,
    [x.movementId, x.entityId],
  );
  return r.rows.map((d) => {
    const read = ReadValues.safeParse(d.read);
    return { documentId: d.id, fileName: d.fileName, source: d.source, check: checkOf(read.success ? read.data : null, x) };
  });
}

async function attendeeIdsOf(db: Db, x: ExpenseFacts): Promise<string[]> {
  const r = await db.query<{ id: string }>(`SELECT attendee_id AS id FROM expense_attendee WHERE expense_id = $1 AND organisation_id = $2 ORDER BY attendee_id`, [x.id, x.organisationId]);
  return r.rows.map((a) => a.id);
}

/**
 * getExpense's answer (expenses.md section 6): the expense, its movement, receipts with their check, requirements
 * and what is missing, attendees, policy checks with their cited passage, and the camera-roll window the phone filters
 * its own photos on (EXP-09: no photo leaves the phone before Attach).
 */
export async function expenseView(db: Db, x: ExpenseFacts): Promise<Record<string, unknown>> {
  const requirements = await requirementsOf(db, x);
  return {
    ...expenseRecord(x),
    movement: await movementOf(x),
    requirements,
    missing: missingOf(requirements),
    receipts: await receiptsOf(db, x),
    attendeeIds: await attendeeIdsOf(db, x),
    checks: await checksOf(db, x),
    cameraRollWindow: { from: addDays(x.date, -CAMERA_ROLL_WINDOW_DAYS), to: addDays(x.date, CAMERA_ROLL_WINDOW_DAYS) },
  };
}
