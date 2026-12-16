/**
 * domain-approval: the approval chain of a supplier bill. Pure functions, no I/O.
 * - stepsRequired: 1 or 2 steps by the entity's threshold (1 in lone mode).
 * - billWarnings: new_bank_account, repeated_bill.
 * - resettingFields / approvalsToReset / stageAfterReset: a change of supplier, total or bank account voids every approval.
 * - approvalState: the Bill screen's ApprovalState for one viewer (youMayApprove feeds To do and the bill lists).
 * - decideApprove / decideReject: the verdict of a tap, or the refusal with its contract error code.
 * - bill-rows / bill-view: the bill screens' rows → records, the payment preview, masked IBANs (pure).
 */
export { stepsRequired, isAtOrAboveThreshold } from "./steps.js";
export { billWarnings, isNewBankAccount, isRepeatedBill, sameWarnings, sameIban, compactIban, type WarnedBill } from "./warnings.js";
export { resettingFields, changeResetsApprovals, approvalsToReset, stageAfterReset, type ChainChange, type ResetField, type ResetRefusal } from "./reset.js";
export { chainOf, isApproverFor, liveApprovals, type Chain } from "./chain.js";
export { approvalState, whyNotYou, modeOf, ruleOf, euroLabel, ALONE_RULE, WAIVED_RULE } from "./state.js";
export { decideApprove, decideReject, type ApproveDecision, type RejectDecision, type Refusal } from "./decide.js";
export { ok, err, type Result, type ApprovalState, type ApprovalMode, type WhyNotYou, type StepNumber, type ChainInput, type ChainBill, type ChainEntity, type ChainPerson, type ChainApproval } from "./types.js";
export { refsOf, maskIban, BANK_NAMES, paymentPreviewOf, fileOfKey, monthRange, OPEN_STAGES } from "./bill-view.js";
export {
  billOf, entityOf, supplierOf, approvalOf, orderOf, warnedOf, chainInputFor,
  type BillRowDb, type EntityRowDb, type SupplierRowDb, type ApprovalRowDb, type OrderRowDb, type EntityView, type PersonView, type OrderView, type BillContext,
} from "./bill-rows.js";
