import { V2 } from "@tramp/contracts";
import { z } from "zod";

/** The bodies and queries of the contract routes (vendors.md section 6, In cells), frozen here by this part. */
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Rhythm = z.enum(["monthly", "quarterly", "twice_a_year", "yearly", "other", "unknown"]);

export const CreateContractBody = z
  .object({
    entityId: z.string().regex(/^ent_[0-9a-z]{6,40}$/),
    supplierId: z.string().regex(/^sup_[0-9a-z]{6,40}$/),
    name: z.string().trim().min(1).max(160),
    amount: V2.Money,
    startsOn: IsoDate,
    endsOn: IsoDate.nullish(),
    lastDateToAct: IsoDate.nullish(),
    autoRenew: z.boolean().optional(),
    billingRhythm: Rhythm.nullish(),
  })
  .strict()
  .refine((b) => !b.endsOn || b.endsOn >= b.startsOn, { message: "endsOn is before startsOn", path: ["endsOn"] });
export type CreateContractBody = z.infer<typeof CreateContractBody>;

export const EditContractBody = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    amount: V2.Money.optional(),
    startsOn: IsoDate.optional(),
    endsOn: IsoDate.nullish(),
    lastDateToAct: IsoDate.nullish(),
    autoRenew: z.boolean().optional(),
    billingRhythm: Rhythm.nullish(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: "give at least one field to change" });
export type EditContractBody = z.infer<typeof EditContractBody>;

export const ListContractsQuery = z
  .object({ supplierId: z.string().max(60).optional(), status: z.string().max(20).optional(), entityId: z.string().max(60).optional() })
  .strict();

export const RenewalStatusBody = z
  .object({ status: z.enum(["none", "draft", "requested", "snoozed", "renewed", "not_renewing"]), snoozedUntil: z.string().max(40).nullish() })
  .strict()
  .refine((b) => b.status !== "snoozed" || typeof b.snoozedUntil === "string", { message: "a snooze needs snoozedUntil", path: ["snoozedUntil"] });

export const RenewalBody = z
  .object({ startsOn: IsoDate.optional(), endsOn: IsoDate.nullish(), amount: V2.Money.optional(), name: z.string().trim().min(1).max(160).optional() })
  .strict();

export const LinkBody = z
  .object({ subjectType: z.enum(["bill", "movement", "purchase_order", "purchase_request", "document"]), subjectId: z.string().regex(/^[a-z][a-z0-9]{0,7}_[0-9a-z]{6,40}$/) })
  .strict();

export const MergeContractsBody = z
  .object({ primaryId: z.string().regex(/^ctr_[0-9a-z]{6,40}$/), otherIds: z.array(z.string().regex(/^ctr_[0-9a-z]{6,40}$/)).min(1).max(20) })
  .strict();

export const PriceHistoryQuery = z.object({ product: z.string().max(160).optional() }).strict();
