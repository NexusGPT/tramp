import * as portalApi from "../bills-portal/api.js";
import { ApiFailure } from "../../ports/index.js";

/**
 * SEAM: three request families of this route file read svc-bills-portal's stores (`profile_share`, `portal_person`,
 * `fee_form`, `fee_form_line`), so they call ITS exported use cases and add nothing (relay of 16 Dec):
 * - openShare → openProfileShare(db, clock, token) of server/src/areas/bills-portal/api.ts (HR-BILL-16);
 * - inviteSupplier → invitePortalPerson(db, { organisationId, supplierId, email, invitedBy }) of the same file;
 * - getFeeForm, writeFeeForm, sendLine, correctFeeForm → the fee-form use cases, which svc-bills-portal has not
 *   written yet (its fee-form/ folder holds the rules only): each answers 501 not_built naming the missing one.
 * The imports are static: a path built from a variable does not resolve in every runner (vitest answered 500
 * "Unknown variable dynamic import" on HR-BILL-10 and HR-BILL-16).
 */
export type PortalModule = "api" | "fee-form/index";
const MODULES: Record<PortalModule, Readonly<Record<string, unknown>>> = { api: portalApi, "fee-form/index": {} };

export async function portalCall<T>(module: PortalModule, name: string, args: readonly unknown[]): Promise<T> {
  const fn = MODULES[module][name];
  if (typeof fn !== "function") throw new ApiFailure("not_built", `svc-bills-portal has no ${name} yet (server/src/areas/bills-portal/${module}.ts)`);
  return (await (fn as (...a: readonly unknown[]) => Promise<T>)(...args)) as T;
}
