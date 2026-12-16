import { z } from "zod";

/**
 * Money: integer cents and the currency 'EUR'. Never a float, never negative.
 * The direction of a bank movement is its own field (`direction`), so a sum of Money is always a sum of
 * non-negative integers and stays exact (docs/CONTRACT.md "## Money").
 */
export const Currency = z.literal("EUR");
export const Cents = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const Money = z
  .object({
    cents: Cents.describe("Amount in euro cents, an integer. €1,731.40 is 173140."),
    currency: Currency,
  })
  .strict()
  .describe("An amount of money: integer cents plus the currency, always EUR in version 1.");
export type Money = z.infer<typeof Money>;

/** A calendar date, ISO 8601 `YYYY-MM-DD`, read in Europe/Brussels (docs/CONTRACT.md "## Dates"). */
export const IsoDate = z.iso.date().describe("Calendar date YYYY-MM-DD, Europe/Brussels.");
export type IsoDate = z.infer<typeof IsoDate>;

/** An instant, ISO 8601 with its offset, for example 2026-11-17T09:12:00+01:00. */
export const IsoDateTime = z.iso
  .datetime({ offset: true })
  .describe("Instant, ISO 8601 with an explicit offset (Europe/Brussels when written by tramp).");
export type IsoDateTime = z.infer<typeof IsoDateTime>;

/** A month, `YYYY-MM`. */
export const IsoMonth = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .describe("Calendar month YYYY-MM, Europe/Brussels.");
export type IsoMonth = z.infer<typeof IsoMonth>;

/**
 * Every record id carries the prefix of its store (docs/CONTRACT.md "## Ids").
 * The table is TOTAL: a new store is a build error until it gets its prefix.
 */
export const ID_PREFIX = {
  organisation: "org",
  entity: "ent",
  person: "per",
  connection: "con",
  movement: "mv",
  document: "doc",
  pair: "pair",
  open_item: "oi",
  request: "req",
  duplicate: "dup",
  supplier: "sup",
  bill: "bill",
  approval: "apr",
  payment_order: "po",
  event_log: "evt",
} as const;
export type StoreName = keyof typeof ID_PREFIX;
/** The 15 store names in data-map order; contracts/tests/primitives.spec.ts proves it equals the keys of ID_PREFIX. */
export const STORE_NAMES: readonly StoreName[] = [
  "organisation",
  "entity",
  "person",
  "connection",
  "movement",
  "document",
  "pair",
  "open_item",
  "request",
  "duplicate",
  "supplier",
  "bill",
  "approval",
  "payment_order",
  "event_log",
];

/** Ids: `<prefix>_` then 6 to 40 lowercase letters or digits. */
export const ID_BODY = "[0-9a-z]{6,40}";
export function idSchema<S extends StoreName>(store: S) {
  const prefix = ID_PREFIX[store];
  return z
    .string()
    .regex(new RegExp(`^${prefix}_${ID_BODY}$`))
    .describe(`Id of a ${store} record: '${prefix}_' then 6 to 40 lowercase letters or digits.`);
}

export const OrganisationId = idSchema("organisation");
export const EntityId = idSchema("entity");
export const PersonId = idSchema("person");
export const ConnectionId = idSchema("connection");
export const MovementId = idSchema("movement");
export const DocumentId = idSchema("document");
export const PairId = idSchema("pair");
export const OpenItemId = idSchema("open_item");
export const RequestId = idSchema("request");
export const DuplicateId = idSchema("duplicate");
export const SupplierId = idSchema("supplier");
export const BillId = idSchema("bill");
export const ApprovalId = idSchema("approval");

/**
 * SEPA's end-to-end id holds at most 35 characters (docs/CONSTANTS.md C46). The bank adapter sends the payment
 * order id as the end-to-end id AND as the Idempotency-Key, unchanged, so a payment order id is at most 35
 * characters: 'po_' then 6 to 32 lowercase letters or digits. A longer id cannot be built.
 */
export const END_TO_END_ID_MAX = 35;
export const PaymentOrderId = z
  .string()
  .regex(new RegExp(`^${ID_PREFIX.payment_order}_[0-9a-z]{6,${END_TO_END_ID_MAX - ID_PREFIX.payment_order.length - 1}}$`))
  .describe("Id of a payment_order record: 'po_' then 6 to 32 lowercase letters or digits (35 characters at most: SEPA end-to-end id).");
export const EventLogId = idSchema("event_log");

/** An IBAN as printed on a bill or bank screen, spaces allowed. Seeded IBANs are invented (docs/DIGEST.md). */
export const Iban = z
  .string()
  .regex(/^[A-Z]{2}[0-9]{2}[0-9A-Z ]{8,40}$/)
  .describe("IBAN, spaces allowed, for example BE34 0019 9471 8821.");

/** The masked form a screen shows: 'BE12 •••• 2204'. Built by the service, never by the phone. */
export const MaskedIban = z.string().min(4).describe("IBAN with the middle masked, for example 'BE12 •••• 2204'.");

export const Email = z.email().describe("Email address.");

/**
 * A file sent inside a JSON body (photo or PDF). The phone sends a photo as JPEG: HEIC is refused here, before
 * any reader sees it (the own-key reader cannot read it). Journey tests upload the fixture's bytes unchanged:
 * the fake reader recognises a photo by the SHA-256 of its exact bytes.
 */
export const UploadedFile = z
  .object({
    fileName: z.string().min(1).max(200),
    contentType: z.enum(["image/jpeg", "image/png", "application/pdf"]),
    contentBase64: z.string().min(1).describe("The file bytes, base64. Limit: docs/CONSTANTS.md MAX_UPLOAD_BYTES."),
  })
  .strict();
export type UploadedFile = z.infer<typeof UploadedFile>;

/** A short-lived signed link to read a stored file (adapter-files). */
export const SignedFileLink = z
  .object({
    url: z.url(),
    expiresAt: IsoDateTime,
    fileName: z.string(),
    contentType: z.string(),
  })
  .strict();
export type SignedFileLink = z.infer<typeof SignedFileLink>;

/**
 * True when an IBAN passes the ISO 13616 mod-97 check, i.e. it COULD be a real account.
 * Invented data (seed, examples, fixtures) must use IBANs for which this is FALSE (docs/DIGEST.md traps).
 */
export function ibanChecksumOk(iban: string): boolean {
  const compact = iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[0-9A-Z]{8,30}$/.test(compact)) return false;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const digits = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}
