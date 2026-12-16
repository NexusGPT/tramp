import { z } from "zod";
import { SUP_PAYMENT_TERMS_MAX_DAYS } from "./constants.js";

/**
 * The bodies and queries of the supplier routes (vendors.md section 6, In cells), frozen here by this part; the
 * contract keeps them open (V2OpenBody) until it takes these shapes. Unknown keys are refused (strict).
 */
const Name = z.string().trim().min(1).max(120);
const Email = z.string().trim().toLowerCase().email().max(200);
const IbanText = z.string().trim().min(15).max(42);
const EntityId = z.string().regex(/^ent_[0-9a-z]{6,40}$/);

export const AccountInput = z.object({ iban: IbanText, holderName: z.string().trim().min(1).max(140).nullish(), bic: z.string().trim().max(11).nullish() }).strict();
export type AccountInput = z.infer<typeof AccountInput>;

export const ListSuppliersQuery = z
  .object({ search: z.string().trim().max(120).optional(), status: z.string().max(20).optional(), after: z.string().max(60).optional() })
  .strict();

export const CreateSupplierBody = z
  .object({
    name: Name,
    email: Email.nullish(),
    kind: z.enum(["company", "person"]).optional(),
    nationalNumber: z.string().trim().min(5).max(20).nullish(),
    vatNumber: z.string().trim().min(4).max(20).nullish(),
    paymentTermsDays: z.number().int().min(0).max(SUP_PAYMENT_TERMS_MAX_DAYS).nullish(),
    entityIds: z.array(EntityId).max(50).optional(),
    accounts: z.array(AccountInput).max(10).optional(),
  })
  .strict();
export type CreateSupplierBody = z.infer<typeof CreateSupplierBody>;

export const EditSupplierBody = z
  .object({
    name: Name.optional(),
    email: Email.nullish(),
    vatNumber: z.string().trim().min(4).max(20).nullish(),
    nationalNumber: z.string().trim().min(5).max(20).nullish(),
    paymentTermsDays: z.number().int().min(0).max(SUP_PAYMENT_TERMS_MAX_DAYS).nullish(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: "give at least one field to change" });
export type EditSupplierBody = z.infer<typeof EditSupplierBody>;

export const HoldBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();

/** The status to restore when nothing records the one before the hold (docs/CORE-SEAMS-V2.md, master 5376ecb2). */
export const ReleaseBody = z.object({ status: z.enum(["active", "inactive"]).optional() }).strict();

export const ContactBody = z
  .object({ name: z.string().trim().max(120).nullish(), email: Email.nullish(), phone: z.string().trim().max(40).nullish(), isDefault: z.boolean().optional() })
  .strict();
export type ContactBody = z.infer<typeof ContactBody>;

export const DecideBody = z.object({ decision: z.enum(["approve", "reject"]), reason: z.string().trim().max(500).nullish() }).strict();

export const ChangesQuery = z
  .object({ state: z.enum(["pending", "approved", "rejected", "cancelled"]).optional(), supplierId: z.string().max(60).optional() })
  .strict();

/** An ask of a supplier request: bank or tax details, a named file, or version 1's invoice copy. */
const Ask = z.string().regex(/^(bank_account|bank_details|tax_details|invoice_copy|file:[a-z_]{2,40})$/);
export const DraftRequestBody = z.object({ asks: z.array(Ask).min(1).max(10), entityId: EntityId }).strict();

/** The send: the draft as drafted (its outsideMessageId) and the one-use tap token; a missing token is not_allowed. */
export const SendRequestBody = z
  .object({ draft: z.object({ outsideMessageId: z.string().regex(/^req_[0-9a-z]{6,40}$/) }).passthrough(), tapToken: z.string().max(200).optional() })
  .strict();

export const FormAnswerBody = z
  .object({
    bankAccount: AccountInput.optional(),
    taxDetails: z.object({ vatNumber: z.string().trim().min(4).max(20) }).strict().optional(),
    contact: z.object({ name: z.string().trim().max(120).nullish(), email: Email }).strict().optional(),
    /** The six-digit sign-in code the supplier got by mail (SUP-25); checked before anything is written. */
    code: z.string().trim().regex(/^[0-9]{6}$/).optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).some((k) => k !== "code"), { message: "answer at least one ask" });

/** The open form's query: the sign-in code, when the supplier has it. */
export const FormOpenQuery = z.object({ code: z.string().trim().regex(/^[0-9]{6}$/).optional() }).strict();

export const FileInput = z.object({ fileName: z.string().min(1).max(200), contentType: z.string().min(1).max(100), contentBase64: z.string().min(1) }).strict();
export const ImportBody = z.object({ file: FileInput, mode: z.enum(["create", "update"]), dryRun: z.boolean() }).strict();
export const TemplateQuery = z.object({ mode: z.enum(["create", "update"]) }).strict();

export const MergeBody = z.object({ primaryId: z.string().regex(/^sup_[0-9a-z]{6,40}$/), dryRun: z.boolean() }).strict();

export const CategoryBody = z.object({ name: Name }).strict();
export const GroupBody = z.object({ name: Name, operator: z.string().max(20).nullish(), value: z.string().max(200).nullish() }).strict();
export const FieldBody = z
  .object({
    name: Name,
    description: z.string().max(500).nullish(),
    type: z.enum(["text", "yes_no", "number", "date", "select", "multi_select", "email", "url"]),
    options: z.array(z.string().min(1).max(80)).max(100).nullish(),
    expires: z.boolean().optional(),
  })
  .strict();

export const SoftwareUseQuery = z.object({ app: z.string().max(120).optional(), days: z.coerce.number().int().min(1).max(365).optional() }).strict();
