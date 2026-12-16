/**
 * The inputs of the nine portal routes (contracts/src/v2/route-table.ts, file v2-bills-portal; bill-pay.md section 6).
 * Version 2 routes carry no Fastify schema, so each handler parses its own input here; every object is strict, so a
 * field the portal may not set (an IBAN on an invoice, a supplier's paid accounts) is refused as `invalid`.
 */
import { Email, IsoDate, UploadedFile } from "@tramp/contracts";
import { z } from "zod";
import { ApiFailure } from "../../ports/index.js";

const SupplierId = z.string().regex(/^sup_[0-9a-z]{6,40}$/);
const Code = z.string().regex(/^\d{6}$/);
const Euros = z.object({ cents: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), currency: z.literal("EUR") }).strict();

export const CodeBody = z.object({ email: Email }).strict();
export const SessionBody = z.object({ email: Email, code: Code }).strict();
export const SupplierQuery = z.object({ supplierId: SupplierId.optional() }).strict();
export const BillParams = z.object({ billId: z.string().regex(/^bill_[0-9a-z]{6,40}$/) }).strict();
export const CommentBody = z.object({ body: z.string().trim().min(1).max(4000) }).strict();
export const ShareParams = z.object({ shareId: z.string().regex(/^psh_[0-9a-z]{6,40}$/) }).strict();
export const SupplierParams = z.object({ supplierId: SupplierId }).strict();

export const SHARE_PARTS = ["details", "bank_account", "tax", "files"] as const;
export const ShareBody = z
  .object({ supplierId: SupplierId.optional(), what: z.array(z.enum(SHARE_PARTS)).min(1).max(SHARE_PARTS.length), endsOn: IsoDate })
  .strict();

export const InvoiceBody = z
  .object({
    supplierId: SupplierId.optional(),
    entityId: z.string().regex(/^ent_[0-9a-z]{6,40}$/),
    fields: z.object({ number: z.string().trim().min(1).max(100), total: Euros, issuedOn: IsoDate.optional(), dueOn: IsoDate }).strict(),
    file: UploadedFile,
  })
  .strict();

/** A postal address as the portal sends it; supplier.address (jsonb, migration 0004) holds it after approval. */
const Address = z
  .object({ street: z.string().trim().min(1).max(200), postalCode: z.string().trim().min(1).max(20), city: z.string().trim().min(1).max(100), country: z.string().regex(/^[A-Z]{2}$/) })
  .strict();
const TaxDetailsBody = z
  .object({
    enterpriseNumber: z.string().trim().min(1).max(40).optional(),
    vatNumber: z.string().trim().min(1).max(20).optional(),
    nationalNumber: z.string().trim().min(1).max(20).optional(),
    address: Address.optional(),
  })
  .strict()
  .refine((t) => Object.keys(t).length > 0, { message: "tax details name at least one field" });

export const SupplierPatchBody = z
  .object({
    details: z.object({ name: z.string().trim().min(1).max(200).optional(), email: Email.optional() }).strict().optional(),
    taxDetails: TaxDetailsBody.optional(),
    bankAccount: z.object({ iban: z.string().min(1).max(60), holderName: z.string().trim().min(1).max(200), bic: z.string().trim().max(11).optional() }).strict().optional(),
  })
  .strict()
  .refine((b) => b.bankAccount !== undefined || b.taxDetails !== undefined || (b.details !== undefined && Object.keys(b.details).length > 0), {
    message: "a change names details, tax details or a bank account",
  });

/** Parses one input; a failure answers 400 invalid naming each wrong field. */
export function parseOr400<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value ?? {});
  if (parsed.success) return parsed.data;
  throw invalidOf(parsed.error);
}

function invalidOf(error: z.ZodError): ApiFailure {
  const fields = error.issues.map((i) => ({ path: `/${i.path.join("/")}`, problem: i.message }));
  return new ApiFailure("invalid", "the request does not fit the portal's input", { fields });
}
