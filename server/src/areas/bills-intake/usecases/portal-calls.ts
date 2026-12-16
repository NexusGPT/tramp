import { z } from "zod";
import { dbOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { portalCall } from "../portal-seam.js";
import { partsOf } from "./kit.js";

/**
 * The requests of this route file that read svc-bills-portal's stores: each calls that part's exported use case and
 * adds nothing (portal-seam.ts). This part keeps only what is its own: the session, the tap token of a message to a
 * supplier (spine 10: "a message to a supplier leaves only after a person's tap").
 */
export const InviteBody = z.object({ email: z.string().email().max(320), tapToken: z.string().min(1).optional() }).strict();
export const FeeFormBody = z.record(z.string(), z.unknown());

export async function openShare(ctx: UseCaseContext, token: string) {
  return portalCall("api", "openProfileShare", [dbOf(ctx), ctx.ports.clock, token]);
}

export async function inviteSupplier(ctx: UseCaseContext, supplierId: string, body: z.infer<typeof InviteBody>) {
  const { session } = partsOf(ctx);
  if (body.tapToken === undefined) throw new ApiFailure("not_allowed", "a portal invite leaves only after a person's tap: send its tap token");
  return portalCall("api", "invitePortalPerson", [dbOf(ctx), { organisationId: session.organisationId, supplierId, email: body.email.toLowerCase(), invitedBy: session.personId, tapToken: body.tapToken }]);
}

export type FeeFormCall = "getFeeForm" | "writeFeeForm" | "sendLine" | "correctFeeForm";
export async function feeForm(ctx: UseCaseContext, call: FeeFormCall, input: { entityId: string; year: string; lineId?: string; body?: unknown; query?: unknown }) {
  const { session } = partsOf(ctx);
  if (!/^20\d{2}$/.test(input.year)) throw new ApiFailure("invalid", "the year is a four-digit year", { fields: [{ path: "/params/year", problem: "year" }] });
  return portalCall("fee-form/index", call, [dbOf(ctx), ctx.ports, session, { ...input, year: Number(input.year) }]);
}
