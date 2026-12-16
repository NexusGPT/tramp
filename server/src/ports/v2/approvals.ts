import type pg from "pg";
import type { Session } from "../context.js";
import { ApiFailure } from "../http.js";

/**
 * Approval seams between the approvals part and the parts that own what is approved (docs/CORE-SEAMS-V2.md
 * "Added during wave 2b" and "Later additions"). Each takes the caller's transaction client, so what a handler or
 * guard reads or writes commits or rolls back with the decision itself.
 */
function keyed<T>(what: string) {
  const map = new Map<string, T>();
  return {
    add(key: string, value: T): () => void {
      if (map.has(key)) throw new Error(`${what} '${key}' is already registered`);
      map.set(key, value);
      return () => {
        if (map.get(key) === value) map.delete(key);
      };
    },
    get: (key: string): T | undefined => map.get(key),
    all: (): T[] => [...map.values()],
  };
}

// ---------------------------------------------------------------- the subjects of approval flows (svc-pay-backs, svc-bills-*)
export type ApprovalDecidedState = "approved" | "rejected" | "changes_requested";
export interface ApprovalSubject {
  /**
   * Called once by the approvals part when a flow of this subject type ends a round, inside the decision's own
   * transaction (`db`): the subject's update commits or rolls back with the decision (master 1fc58f0).
   */
  onDecided(input: { subjectId: string; flowState: ApprovalDecidedState; round: number; db: pg.PoolClient }): Promise<void>;
}
const subjects = keyed<ApprovalSubject>("an approval subject");
export const registerApprovalSubject = (subjectType: string, handler: ApprovalSubject): (() => void) => subjects.add(subjectType, handler);
export const approvalSubjectOf = (subjectType: string): ApprovalSubject | undefined => subjects.get(subjectType);
/** The approvals part calls this at each flow end, in its transaction; false when no part owns the subject type yet. */
export async function notifyApprovalDecided(input: { subjectType: string; subjectId: string; flowState: ApprovalDecidedState; round: number; db: pg.PoolClient }): Promise<boolean> {
  const owner = subjects.get(input.subjectType);
  if (owner === undefined) return false;
  await owner.onDecided({ subjectId: input.subjectId, flowState: input.flowState, round: input.round, db: input.db });
  return true;
}

// ---------------------------------------------------------------- guards on approving or paying a bill (HR-PUR-01, PUR-46)
/** A refusal names why in words the person reads; null lets the approval go on. */
export type BillApprovalGuard = (input: { billId: string; organisationId: string; session: Session; db: pg.PoolClient }) => Promise<{ refuse: string } | null>;
const guards: BillApprovalGuard[] = [];
/** A part adds a guard (svc-purchasing: overbilling against the purchase order); every guard runs, in registration order. */
export function registerBillApprovalGuard(guard: BillApprovalGuard): () => void {
  guards.push(guard);
  return () => {
    const i = guards.indexOf(guard);
    if (i >= 0) guards.splice(i, 1);
  };
}
export const billApprovalGuards = (): readonly BillApprovalGuard[] => [...guards];
/**
 * Runs every guard before any write of approveBill (core-seams-v2) and createPaymentOrder (svc-bills-pay); the first
 * refusal answers 403 not_allowed with the guard's text.
 */
export async function requireBillApprovalGuards(input: { billId: string; organisationId: string; session: Session; db: pg.PoolClient }): Promise<void> {
  for (const guard of [...guards]) {
    const answer = await guard(input);
    if (answer !== null) throw new ApiFailure("not_allowed", answer.refuse);
  }
}
