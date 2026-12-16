import { createHash } from "node:crypto";
import { BankAccount, formatEuro, SheetLanguage } from "@tramp/contracts";
import type { RequestsApi } from "@tramp/contracts";
import { z } from "zod";
import { documentFileKey, SIGNED_LINK_SECONDS } from "../adapters/files/index.js";
import { dbOf, notFound, sessionOf } from "../core/index.js";
import { randomBody } from "../core/ids.js";
import { ApiFailure, brusselsDateTime } from "../ports/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";

/** docs/CONSTANTS.md C17: a draft's tap token sends for 15 minutes, once. */
export const TAP_TOKEN_VALID_MINUTES = 15;
export const EXPECTED_FILE_NAME = "expected-document.pdf";

/** Only this hash of a tap token is stored (contracts/src/service-records.ts TapToken). */
export const hashTapToken = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

const Facts = z.object({
  movement_id: z.string(), entity_id: z.string(), paid_on: z.string(), direction: z.enum(["out", "in"]),
  amount_cents: z.coerce.number().int().min(0), counterparty: z.string(), reference: z.string().nullable(), bank_account_iban: z.string(),
  entity_name: z.string(), mailbox: z.string().nullable(), bank_accounts: z.array(BankAccount), sheet_language: SheetLanguage,
  open_item_id: z.string().nullable(), open_state: z.string().nullable(),
  supplier_name: z.string().nullable(), supplier_email: z.string().nullable(), person_name: z.string(),
});
export type RequestFacts = z.infer<typeof Facts> & { open_item_id: string };

const compact = (iban: string) => iban.replace(/\s+/g, "").toUpperCase();

/**
 * The payment, its entity, its open item and its supplier, read in ONE query filtered on the caller's scope.
 * The supplier is the organisation's supplier that was paid on this IBAN before, else the one named as the bank
 * names the counterparty. Missing or out of scope → not_found; no open item left to chase → conflict.
 */
export async function loadRequestFacts(ctx: UseCaseContext, session: Session, movementId: string): Promise<RequestFacts> {
  const { rows } = await dbOf(ctx).pool.query(
    `SELECT m.id AS movement_id, m.entity_id, m.date::text AS paid_on, m.direction, m.amount_cents, m.counterparty, m.reference,
            m.bank_account_iban, e.name AS entity_name, e.mailbox, e.bank_accounts, e.sheet_language,
            o.id AS open_item_id, o.state AS open_state, s.name AS supplier_name, s.email AS supplier_email,
            (SELECT p.name FROM person p WHERE p.id = $4 AND p.organisation_id = e.organisation_id) AS person_name
       FROM movement m JOIN entity e ON e.id = m.entity_id
       LEFT JOIN open_item o ON o.movement_id = m.id AND o.entity_id = m.entity_id
       LEFT JOIN LATERAL (
         SELECT x.name, x.email FROM supplier x
          CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM unnest(x.known_ibans) k
                               WHERE upper(replace(k, ' ', '')) = upper(replace(m.counterparty_iban, ' ', ''))) AS paid_here) h
          WHERE x.organisation_id = e.organisation_id AND (h.paid_here OR lower(x.name) = lower(m.counterparty))
          ORDER BY h.paid_here DESC, x.id LIMIT 1) s ON true
      WHERE m.id = $1 AND m.entity_id = ANY($2::text[]) AND e.organisation_id = $3`,
    [movementId, session.entityIds, session.organisationId, session.personId],
  );
  if (rows.length === 0) throw notFound();
  const f = Facts.parse(rows[0]);
  if (f.open_item_id === null || f.open_state === null || f.direction !== "out") throw new ApiFailure("conflict", "this payment has no document to ask for");
  if (f.open_state === "closed") throw new ApiFailure("conflict", "this payment already has its document");
  return { ...f, open_item_id: f.open_item_id };
}

const refuse = (message: string) => new ApiFailure("invalid", message, { fields: [{ path: "/movementId", problem: message }] });

/** From: the entity's own mailbox. A request never leaves from any other address. */
export function mailboxOf(f: RequestFacts): string {
  if (f.mailbox === null) throw refuse("this entity has no mailbox to send from");
  return f.mailbox;
}

/**
 * The 'expected document, no accounting value' sheet, in the entity's sheet language (adapter-pdf), from the same
 * values as getMovement's `expected` block: an account the entity does not list prints masked ('BE12 •••• 2204').
 */
export function expectedSheet(ctx: UseCaseContext, f: RequestFacts): Promise<{ bytes: Uint8Array; pages: number }> {
  const c = compact(f.bank_account_iban);
  const account = f.bank_accounts.find((a) => compact(a.iban) === c);
  return ctx.ports.pdf.expectedDocument({
    language: f.sheet_language, entityName: f.entity_name, supplier: f.supplier_name ?? f.counterparty,
    amount: { cents: f.amount_cents, currency: "EUR" }, paidOn: f.paid_on, reference: f.reference, accountLabel: account?.label ?? `${c.slice(0, 4)} •••• ${c.slice(-4)}`,
  });
}

/** Subject and body of the email, as contracts/examples/draftRequest.garage-nordique.json writes them. */
export function draftText(f: RequestFacts, today: string): { subject: string; body: string } {
  const amount = formatEuro({ cents: f.amount_cents, currency: "EUR" });
  const sameYear = f.paid_on.slice(0, 4) === today.slice(0, 4);
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(new Date(`${f.paid_on}T00:00:00Z`));
  const ref = f.reference === null ? "" : ` with the reference ${f.reference}`;
  return {
    subject: `Invoice for our payment of ${amount}`,
    body: `Hello,\n\nOn ${day} we paid you ${amount}${ref}. We have not received the invoice for this payment yet.\n\nCould you send it to this address?\n\nKind regards,\n${f.person_name}\n${f.entity_name}`,
  };
}

/** POST /v1/requests/drafts: The email to the supplier before it leaves, with its one-time tap token. Sends nothing. */
export async function draftRequest(ctx: UseCaseContext, input: RouteInput<undefined, undefined, z.infer<typeof RequestsApi.DraftRequestBody>>): Promise<z.infer<typeof RequestsApi.RequestDraft>> {
  const session = sessionOf(ctx);
  const f = await loadRequestFacts(ctx, session, input.body.movementId);
  const from = mailboxOf(f);
  const to = f.supplier_email;
  if (to === null) throw refuse("no email address is known for this supplier");
  const sheet = await expectedSheet(ctx, f);
  const key = documentFileKey(f.entity_id, f.movement_id, EXPECTED_FILE_NAME);
  await ctx.ports.files.put({ key, bytes: sheet.bytes, contentType: "application/pdf" });
  const link = await ctx.ports.files.signedRead({ key, fileName: EXPECTED_FILE_NAME, contentType: "application/pdf", expiresInSeconds: SIGNED_LINK_SECONDS });
  const now = ctx.ports.clock.now();
  const tapToken = `tap_${randomBody(32)}`;
  const tapTokenExpiresAt = brusselsDateTime(new Date(Date.parse(now) + TAP_TOKEN_VALID_MINUTES * 60_000));
  await dbOf(ctx).pool.query(
    `INSERT INTO tap_token (token_sha256, person_id, movement_id, expires_at, used_at, created_at) VALUES ($1, $2, $3, $4, NULL, $5)`,
    [hashTapToken(tapToken), session.personId, f.movement_id, tapTokenExpiresAt, now],
  );
  return {
    movementId: f.movement_id, to, from, ...draftText(f, ctx.ports.clock.today()),
    attachment: { fileName: EXPECTED_FILE_NAME, pages: sheet.pages, link }, tapToken, tapTokenExpiresAt,
  };
}
