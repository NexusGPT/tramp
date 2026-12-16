import { V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { invalidField, parseInput } from "../input.js";
import { documentSynced, readVatCheck, writeVatCheck } from "./vat-store.js";
import { VatCheck } from "../records.js";

const Body = z.object({ vat: V2.Money.nullable().optional(), recoverable: V2.Money.nullable().optional(), notRecoverable: z.literal(true).optional() }).strict();

/**
 * PATCH /v1/vat-checks/{vatCheckId} (correctVatCheck, rule 16): a person's figures make the check ready (source
 * `person`, decided_by the person). notRecoverable sets the recoverable to zero. The recoverable part cannot exceed
 * the VAT, and both keep one currency. A document whose line is already synced answers 409.
 */
export async function correctVatCheck(ctx: UseCaseContext, vatCheckId: string, body: unknown): Promise<VatCheck> {
  const b = parseInput(Body, body);
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  return withTransaction(db, async (client) => {
    const current = await readVatCheck(client, session.organisationId, session.entityIds, vatCheckId, true);
    if (current === null) throw notFound();
    if (await documentSynced(client, session.organisationId, current.documentId)) throw new ApiFailure("conflict", "the line of this document is synced: correct it in the accounting software");
    const vat = b.vat !== undefined ? b.vat : current.vat;
    let recoverable = b.recoverable !== undefined ? b.recoverable : current.recoverable;
    if (b.notRecoverable === true) {
      if (b.recoverable !== undefined && b.recoverable !== null && b.recoverable.cents > 0) throw invalidField("recoverable", "notRecoverable and a recoverable amount contradict");
      if (vat === null) throw invalidField("vat", "type the VAT amount first");
      recoverable = { cents: 0, currency: vat.currency };
    }
    if (recoverable !== null) {
      if (vat === null) throw invalidField("vat", "a recoverable part needs the VAT amount");
      if (recoverable.currency !== vat.currency) throw invalidField("recoverable", `in the VAT's currency, ${vat.currency}`);
      if (recoverable.cents > vat.cents) throw invalidField("recoverable", "the recoverable part cannot exceed the VAT");
    }
    const next = VatCheck.parse({ ...current, vat, recoverable, source: "person", confidence: null, decidedBy: session.personId });
    await writeVatCheck(client, next);
    return next;
  });
}
