import { z } from "zod";
import { DuplicateId, EntityId, IsoDate, Money, MovementId } from "../primitives.js";
import { DuplicateVerdict } from "../stores.js";
import { EntityRef, SupplierRef } from "./views.js";

export const ListDuplicatesQuery = z
  .object({ entityId: EntityId.optional(), open: z.enum(["true", "false"]).optional().describe("true = only undecided.") })
  .strict();

export const DuplicateView = z
  .object({
    id: DuplicateId,
    entity: EntityRef,
    supplier: SupplierRef,
    amount: Money.describe("The amount paid each time (counted once in 'waiting')."),
    timesPaid: z.number().int().min(2),
    daysApart: z.number().int().min(0),
    payments: z
      .array(
        z
          .object({
            movementId: MovementId,
            date: IsoDate,
            time: z.string().nullable(),
            accountLabel: z.string(),
            documentLabel: z.string().nullable().describe("e.g. 'Invoice LP-4471'; null for the second time."),
            matched: z.boolean(),
          })
          .strict(),
      )
      .min(2),
    sharedFields: z.array(z.enum(["supplier", "amount", "reference", "iban"])),
    verdict: DuplicateVerdict.nullable(),
    refundToAsk: z.boolean(),
  })
  .strict();
export const ListDuplicatesResponse = z.object({ items: z.array(DuplicateView) }).strict();
export const DuplicateParams = z.object({ duplicateId: DuplicateId }).strict();
export const DecideDuplicateBody = z.object({ verdict: DuplicateVerdict }).strict();
