import { V2 } from "@tramp/contracts";
import { z } from "zod";
import { ApiFailure } from "../../ports/index.js";
import { RUN_MAX_ORDERS } from "./constants.js";

/**
 * The bodies of the bill-pay requests, written from the In cell of docs/spec/bill-pay.md section 6 (the contract keeps
 * version 2 bodies open until each part freezes them; these are this part's frozen shapes, handed back in the handoff).
 * A version 2 route file validates its own inputs (app.ts attaches schemas to version 1 routes only).
 */
const Id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[0-9a-z]{6,40}$`));
export const IsoDate = z.iso.date();

export const PaidElsewhereBody = z.object({ how: z.string().trim().min(1).max(200), date: IsoDate }).strict();
export const CreateRunBody = z
  .object({
    name: z.string().trim().min(1).max(120),
    billIds: z.array(Id("bill")).max(RUN_MAX_ORDERS).optional(),
    orderIds: z.array(Id("po")).max(RUN_MAX_ORDERS).optional(),
  })
  .strict()
  .refine((b) => (b.billIds?.length ?? 0) + (b.orderIds?.length ?? 0) > 0, "name at least one bill or order");
export const ReleaseRunBody = z.object({ requestedDate: IsoDate, instant: z.boolean().optional() }).strict();
export const RetryBody = z.object({ orderIds: z.array(Id("po")).min(1).max(RUN_MAX_ORDERS) }).strict();
export const SendRemittanceBody = z.object({ tapToken: z.string().min(1).max(200).optional() }).strict();
export const CreditsQuery = z.object({ supplierId: Id("sup").optional(), state: z.enum(["draft", "open", "used", "archived"]).optional() }).strict();
export const AddCreditBody = z
  .object({ supplierId: Id("sup"), number: z.string().trim().min(1).max(60), amount: V2.Money, issuedOn: IsoDate.optional(), documentId: Id("doc").optional() })
  .strict();
export const ApplyCreditBody = z.object({ billId: Id("bill"), amount: V2.Money }).strict();
export const OutsidePaymentsBody = z.object({ csv: z.string().min(1).max(2_000_000), fileName: z.string().max(200).optional() }).strict();
export const FeeFormParams = z.object({ entityId: Id("ent"), year: z.coerce.number().int().min(2000).max(2100) });

/** Parses one input with its schema; a mismatch is 400 invalid naming each field (never a cast). */
export function parse<T>(schema: z.ZodType<T>, value: unknown, where: string): T {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  const fields = r.error.issues.map((i) => ({ path: `${where}/${i.path.join("/")}`, problem: i.message }));
  throw new ApiFailure("invalid", `the ${where} does not match the request`, { fields });
}

export const pathParam = (params: unknown, name: string): string => {
  const v = (params as Record<string, unknown> | undefined)?.[name];
  if (typeof v !== "string") throw new ApiFailure("invalid", `the path parameter ${name} is missing`);
  return v;
};
