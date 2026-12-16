import { z } from "zod";
import type { UseCaseContext } from "../../../ports/index.js";
import { SKIPPED_OUTCOMES } from "../constants.js";
import { IsoDate } from "../input.js";
import { partsOf } from "./kit.js";

/**
 * GET /v1/bill-intake/log (listIntakeMail): the `intake_mail` lines of extension.md, newest first, in the person's
 * scope (a line of an entity outside it is never shown). `outcome=skipped` is the filter "Skipped" of BILL-14:
 * filtered, duplicate and unreadable lines only. A masked line (mask_filtered) shows neither sender nor subject.
 */
const OUTCOMES = ["drafts", "duplicate", "unreadable", "filtered", "split", "matched", "refused_unknown_sender", "refused_not_authenticated", "no_attachment", "forwarding_confirmation"] as const;
export const IntakeLogQuery = z
  .object({
    purpose: z.enum(["bills", "receipts", "pay_backs", "contracts"]).default("bills"),
    entityId: z.string().optional(),
    outcome: z.enum([...OUTCOMES, "skipped"]).optional(),
    from: IsoDate.optional(),
    to: IsoDate.optional(),
  })
  .strict();

export async function listIntakeMail(ctx: UseCaseContext, q: z.infer<typeof IntakeLogQuery>) {
  const { session, sql } = partsOf(ctx);
  const outcomes = q.outcome === undefined ? [...OUTCOMES] : q.outcome === "skipped" ? [...SKIPPED_OUTCOMES] : [q.outcome];
  const masked = (await sql<{ m: boolean }>(`SELECT mask_filtered AS m FROM intake_setting WHERE organisation_id = $1`, [session.organisationId]))[0]?.m ?? false;
  const rows = await sql<Record<string, unknown>>(
    `SELECT id, intake_address_id, entity_id, address, message_id, received_at, sender, subject, outcome, reason, bill_ids, made_ids, skipped_files, reply_state
       FROM intake_mail
      WHERE organisation_id = $1 AND purpose = $2 AND outcome = ANY($3::text[]) AND (entity_id IS NULL OR entity_id = ANY($4::text[]))
        AND ($5::text IS NULL OR entity_id = $5) AND ($6::date IS NULL OR received_at >= $6::date) AND ($7::date IS NULL OR received_at < $7::date + 1)
      ORDER BY received_at DESC, id LIMIT 500`,
    [session.organisationId, q.purpose, outcomes, session.entityIds, q.entityId ?? null, q.from ?? null, q.to ?? null],
  );
  const hide = (r: Record<string, unknown>) => masked && r.outcome === "filtered";
  return {
    lines: rows.map((r) => ({
      id: r.id, intakeAddressId: r.intake_address_id, entityId: r.entity_id, address: r.address, messageId: r.message_id, receivedAt: r.received_at,
      sender: hide(r) ? "masked" : r.sender, subject: hide(r) ? "masked" : r.subject, outcome: r.outcome, reason: r.reason,
      billIds: r.bill_ids, madeIds: r.made_ids, skippedFiles: r.skipped_files, replyState: r.reply_state,
    })),
  };
}
