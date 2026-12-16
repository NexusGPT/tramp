import type { V2 } from "@tramp/contracts";
import type { Session } from "../context.js";
import { ApiFailure } from "../http.js";

/**
 * Seam 3 of version 2: ports between areas. The owning part registers its port (registerAreaPort); a caller asks
 * areaPort(name), which answers 501 not_built until the owner lands. 02-REGISTRY.md part 2; docs/CORE-SEAMS-V2.md
 * added `approvals.decide`, `expenses` and `payBacks` (asked by svc-notices and svc-mobile-home).
 */
/**
 * A foreign amount with no exchange rate for its date (round 3 ruling "A foreign bill with no exchange rate at
 * approval"): `amount` (the euro total) is null and this mark rides beside it; the chain takes two steps and says why.
 */
export interface NoRateMark {
  ownAmount: V2.Money;
  /** The date no ECB rate is published on or before. */
  rateDate: string;
}
/** Who submits when no person does (a job, the supplier portal): never counted as an approver of the item. */
export interface SystemSubmitter {
  type: "tramp" | "supplier_portal";
  /** The portal person (ptp_) for the portal; null for tramp's own jobs. */
  id: string | null;
}
type SubmitFields = { subjectType: string; subjectId: string; entityId: string; amount: V2.Money | null; noRate?: NoRateMark; requesterPersonId?: string; creatorPersonId?: string };

export interface AreaPorts {
  /** approvals.md: open the one approval flow of a subject, read its state, decide a step. Owner: svc-approvals. */
  approvals: {
    /** requesterPersonId / creatorPersonId: the payee and the person who raised the item, when not the session's person; neither is ever an approver of the item. */
    submit(input: SubmitFields & { session: Session }): Promise<{ flowId: string; state: string }>;
    /** The same submit with no person session; optional until svc-approvals registers it (callers: approvalSubmitAsSystem()). */
    submitAsSystem?(input: SubmitFields & { organisationId: string; submitter: SystemSubmitter }): Promise<{ flowId: string; state: string }>;
    stateOf(input: { subjectType: string; subjectId: string }): Promise<{ flowId: string; state: string } | null>;
    /** The open approvals a person's removal would leave without an approver (security-roles.md rule 7). Optional until registered. */
    removalBlockers?(input: { organisationId: string; personId: string }): Promise<{ count: number; subjectIds: string[] }>;
    /** Ends the latest pending flow of a subject (state reset), so the subject can submit again (a pay-back sent back to draft or raised while pending). Optional until svc-approvals registers it; callers answer 501 without it. */
    reset?(input: { session: Session; subjectType: string; subjectId: string; reason: string }): Promise<{ flowId: string; state: "reset" } | null>;
    /** One approve per item as `session`'s person, each in its own transaction with the same checks; answers in the items' order. Optional until svc-approvals registers it. */
    bulkApprove?(input: { session: Session; items: Array<{ subjectType: string; subjectId: string }> }): Promise<Array<{ subjectId: string; outcome: "approved" | "skipped" | "refused"; reason?: string }>>;
    /** A person deactivated or removed hands their open approval tasks over (security-roles.md deactivatePeople handOver): called inside the removal's transaction. Optional until svc-approvals registers it. */
    handOver?(input: { organisationId: string; fromPersonId: string; toPersonId: string | null; tx: unknown }): Promise<{ moved: number }>;
    /**
     * Approve or reject the current step as `session`'s person (a chat button, the To do's Approve). Optional so the
     * part built before this seam still registers; callers go through approvalDecide(), which answers 501 without it.
     */
    decide?(input: { session: Session; subjectType: string; subjectId: string; verdict: "approve" | "reject"; comment?: string | null }): Promise<{ flowId: string; state: string }>;
  };
  /** notifications.md: the one notice record; delivery follows each person's preferences. Owner: svc-notices. */
  notices: {
    send(input: { organisationId: string; entityId: string | null; recipientPersonId: string; kind: string; subjectType: string; subjectId: string | null; facts: Record<string, unknown>; dedupeKey: string }): Promise<{ noticeId: string; created: boolean }>;
  };
  /** accounting-coding.md: the coding of a subject's lines; locked after sync. Owner: svc-coding. */
  coding: {
    codingsOf(input: { subjectType: string; subjectId: string }): Promise<V2.Coding[]>;
  };
  /** accounting-sync.md: queue one push to the accounting software (one sync_item per subject and operation). Owner: svc-sync. */
  sync: {
    /** entityId: the subject's company, whose accounting connection takes the entry (optional until every caller passes it). */
    queue(input: { subjectType: string; subjectId: string; entityId?: string; writtenByArea: string; operation: "push" | "reverse" | "delete"; accountingDate: string; amount: V2.Money }): Promise<{ syncItemId: string }>;
  };
  /** multi-entity.md: the stored ECB rates read by convertMoney. Owner: svc-entities. */
  fx: {
    ratesAround(input: { currencies: readonly string[]; date: string }): Promise<V2.FxRateRow[]>;
  };
  /** budgets.md: the budget line of a subject and the snapshot written once at submission. Owner: svc-budgets. */
  budgets: {
    snapshotFor(input: { subjectType: string; subjectId: string; amount: V2.Money; at: string }): Promise<V2.BudgetSnapshot | null>;
  };
  /** developer-platform.md section 7: one developer notice of a listed type; writes the webhook_event row and one delivery per active, verified subscription of the organisation listing the type. Ids only in the object: never a name or an amount. Owner: svc-developer. */
  webhooks: {
    emit(input: { organisationId: string; entityId: string | null; type: string; object: Record<string, string>; eventLogId: string | null }): Promise<void>;
  };
  /** ai-agents.md: one AI proposal; refuses with needs_ai_key without a key. Owner: svc-ai-helpers. */
  ai: {
    propose(input: { session: Session | null; organisationId: string; subjectType: string; subjectId: string; kind: string; prompt: Record<string, unknown> }): Promise<V2.AiProposal>;
  };
  /** expenses.md EXP-02: match a captured receipt to a card payment of the person; null when none fits. Owner: svc-expenses. */
  expenses: {
    match(input: { session: Session; captureId: string; documentId: string | null; amount: V2.Money | null; date: string | null; merchant: string | null }): Promise<{ expenseId: string; movementId: string } | null>;
    /** The capture's undo: takes the document off the person's own expense; a second call changes nothing; a signed declaration never leaves. Optional until the expenses part registers it. */
    detach?(input: { session: Session; captureId: string; documentId: string; expenseId: string }): Promise<{ detached: boolean }>;
  };
  /** reimbursements.md POST /v1/pay-backs/receipts: a draft pay-back from a captured receipt. Owner: svc-pay-backs. */
  payBacks: {
    draftFromReceipt(input: { session: Session; captureId: string; documentId: string | null; amount: V2.Money | null; date: string | null; merchant: string | null }): Promise<{ payBackId: string }>;
  };
}
export type AreaPortName = keyof AreaPorts;
const areaPorts = new Map<AreaPortName, unknown>();

/** `standIn` (tests): replaces the registered port while it stands; its undo puts that one back. Any other second registration throws. */
export function registerAreaPort<K extends AreaPortName>(name: K, impl: AreaPorts[K], opts: { standIn?: boolean } = {}): () => void {
  const previous = areaPorts.get(name);
  if (previous !== undefined && opts.standIn !== true) throw new Error(`the area port '${name}' is already registered`);
  areaPorts.set(name, impl);
  return () => {
    if (areaPorts.get(name) !== impl) return;
    if (previous === undefined) areaPorts.delete(name); else areaPorts.set(name, previous);
  };
}

/** The port of another area; 501 not_built until its owning part registers it. */
export function areaPort<K extends AreaPortName>(name: K): AreaPorts[K] {
  const impl = areaPorts.get(name);
  if (impl === undefined) throw new ApiFailure("not_built", `the '${name}' port is not built yet`);
  return impl as AreaPorts[K];
}

/** approvals.decide, or 501 not_built naming it while the approvals part registers no decide. */
export function approvalDecide(): NonNullable<AreaPorts["approvals"]["decide"]> {
  const approvals = areaPort("approvals");
  if (approvals.decide === undefined) throw new ApiFailure("not_built", "the 'approvals.decide' port is not built yet");
  return approvals.decide.bind(approvals);
}

/** approvals.submitAsSystem, or 501 not_built naming it while the approvals part registers none. */
export function approvalSubmitAsSystem(): NonNullable<AreaPorts["approvals"]["submitAsSystem"]> {
  const approvals = areaPort("approvals");
  if (approvals.submitAsSystem === undefined) throw new ApiFailure("not_built", "the 'approvals.submitAsSystem' port is not built yet");
  return approvals.submitAsSystem.bind(approvals);
}
