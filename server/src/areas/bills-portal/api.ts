/**
 * What other parts call in the supplier portal part (no route of their own here):
 * - svc-bills-intake: `GET /share/{token}` answers openProfileShare; `POST /v1/suppliers/{supplierId}/portal-invite`
 *   calls invitePortalPerson (it keeps the tap token and the outside message).
 * - the fee form routes (svc-bills-intake, svc-bills-pay): the 281.50 rules of BILL-80, BILL-81, BILL-82, and
 *   taxDetailsOf, BILL-80's check read from the stored supplier.
 * - the staff routes that take portal access away (svc-suppliers, svc-bills-intake): removePortalPerson,
 *   revokeSupplierPortalAccess and detachPortalEmail; each ends the sessions it touches.
 */
export { openProfileShare } from "./usecases/open-profile-share.js";
export type { SharedProfile } from "./usecases/open-profile-share.js";
export { FEE_FORM_KINDS, proposeKind } from "./fee-form/kinds.js";
export type { FeeFormKind, KindProposal, KindRule } from "./fee-form/kinds.js";
export { taxDetailsCheck } from "./fee-form/tax-details.js";
export { taxDetailsOf } from "./usecases/tax-details-of.js";
export type { TaxDetails, TaxDetailsCheck } from "./fee-form/tax-details.js";
export { feeFormBeneficiaries } from "./fee-form/yearly.js";
export type { FeeFormBeneficiary, FeePayment } from "./fee-form/yearly.js";
export { feeFormFile } from "./fee-form/file.js";
export type { BeneficiaryIdentity } from "./fee-form/file.js";
export { detachPortalEmail, invitePortalPerson, removePortalPerson, revokeSupplierPortalAccess } from "./usecases/portal-access-admin.js";
