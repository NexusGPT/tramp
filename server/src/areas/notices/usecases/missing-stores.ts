import { ApiFailure } from "../../../ports/index.js";

/**
 * The routes of this part that are not built yet, each with its reason (lead's rule of 15 Dec: a 501 names what is
 * missing, never a normal-looking answer). Every store of section 5 now has its table (0003, 0004).
 */
export const NOT_BUILT: Readonly<Record<string, string>> = {
  draftOutsideMessage: "NOTE-44 (P2): drafting an outside message for every kind is not built yet; version 1's POST /v1/requests/drafts serves the supplier request",
};

export function notBuiltYet(operationId: string): never {
  throw new ApiFailure("not_built", `${operationId}: ${NOT_BUILT[operationId] ?? "not built yet"}`);
}
