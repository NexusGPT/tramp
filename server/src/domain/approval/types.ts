import type { Approval, Bill, BillsApi, Money, Person, PersonRef } from "@tramp/contracts";
import type { z } from "zod";

/**
 * The inputs of the approval chain (domain-approval). Pure data: the use cases read the stores, filter on
 * the session's entity ids, and hand the rows here. Nothing in this folder does I/O.
 */

/** A value, or the reason there is none. Every refusal of this folder travels as `ok: false`, never a throw. */
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
export const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
export const err = <E>(error: E): { ok: false; error: E } => ({ ok: false, error });

export type ApprovalState = z.infer<typeof BillsApi.ApprovalState>;
export type WhyNotYou = z.infer<typeof BillsApi.WhyNotYou>;
export type ApprovalMode = z.infer<typeof BillsApi.ApprovalMode>;
export type StepNumber = 1 | 2;

/** The bill fields the chain reads. */
export type ChainBill = Pick<Bill, "id" | "entityId" | "total" | "stage" | "createdBy">;

/** The entity of the bill: its organisation (for scope) and its threshold (docs/CONSTANTS.md C6). */
export interface ChainEntity {
  id: string;
  organisationId: string;
  approvalThreshold: Money;
}

/** A person as the chain sees them. Pass EVERY person of the organisation, invited and removed included. */
export type ChainPerson = Pick<Person, "id" | "organisationId" | "status" | "access" | "jobTitle">;

/** An approval row of the bill. Pass every row, reset ones included: the chain ignores `reset: true`. */
export type ChainApproval = Pick<Approval, "personId" | "step" | "verdict" | "at" | "reset">;

export interface ChainInput {
  bill: ChainBill;
  entity: ChainEntity;
  people: readonly ChainPerson[];
  approvals: readonly ChainApproval[];
  /** How a screen names a person (name + initials). The caller owns it: the contract stores no initials. */
  refOf: (personId: string) => PersonRef;
}
