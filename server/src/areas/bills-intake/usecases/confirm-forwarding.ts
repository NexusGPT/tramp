import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { idOf } from "../input.js";
import { partsOf } from "./kit.js";

/**
 * POST /v1/bill-intake/forwarding/confirm (confirmForwarding): a mail provider's "confirm forwarding" email landed in
 * the log (outcome `forwarding_confirmation`); confirming opens the provider's link from that email. The mail port
 * has no "open the confirmation link" call yet (core seam), so after the checks the request answers 501 naming it.
 */
export const ConfirmForwardingBody = z.object({ intakeMailId: idOf("iml") }).strict();

export async function confirmForwarding(ctx: UseCaseContext, body: z.infer<typeof ConfirmForwardingBody>) {
  const { session, sql } = partsOf(ctx);
  const line = (await sql<{ outcome: string }>(`SELECT outcome FROM intake_mail WHERE id = $1 AND organisation_id = $2 AND (entity_id IS NULL OR entity_id = ANY($3::text[]))`, [body.intakeMailId, session.organisationId, session.entityIds]))[0];
  if (line === undefined) throw notFound();
  if (line.outcome !== "forwarding_confirmation") throw new ApiFailure("invalid", "this intake line is not a forwarding confirmation", { fields: [{ path: "/body/intakeMailId", problem: line.outcome }] });
  throw new ApiFailure("not_built", "the mail port cannot open a provider's forwarding confirmation link yet (core seam: MailPort.confirmForwarding)");
}
