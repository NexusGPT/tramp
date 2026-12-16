import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { PaymentOrder, V2 } from "@tramp/contracts";
import { z } from "zod";
import { DEV_WEBHOOK_HEADERS_MAX } from "./constants.js";

/**
 * tramp's notice event types (docs/spec/developer-platform.md section 7.2, tramp's names), plus approval.approved and
 * approval.rejected, which tramp sends with no Ramp row (section 7.2's last line; approvals.md APR-53).
 */
export const NOTICE_EVENTS: readonly string[] = [
  "accounting.synced", "approval.approved", "approval.outside_requested", "approval.rejected", "approval.outside_reset", "approval.overruled", "approval.step_advanced",
  "bill.approved", "bill.archived", "bill.created", "bill.drafted", "bill.paid", "bill.rejected", "bill.updated", "coding.updated",
  "contract.archived", "contract.created", "contract.deleted", "contract.document_added", "contract.renewal_milestone",
  "contract.updated", "entity.created", "item_receipt.created", "itinerary.cancelled", "itinerary.created", "itinerary.updated",
  "movement.document_added", "movement.ready_for_review", "movement.requirements_met_changed", "pay_back.batch_paid",
  "pay_back.ready_for_review", "payment_order.updated", "person.invite_accepted", "purchase_order.archived",
  "purchase_order.created", "purchase_order.updated", "purchase_request.created", "purchase_request.modified",
  "purchase_request.updated", "supplier.activated", "supplier.approved", "supplier.updated", "test.event",
];

/** Header names a subscription cannot set (section 7.5 rules). Compared without case. */
export const RESERVED_HEADERS: readonly string[] = ["x-tramp-signature", "x-tramp-webhook-id", "content-type", "content-length", "host", "user-agent", "authorization"];

export const CreateWebhookBody = z
  .object({
    endpointUrl: z.string().max(2000),
    eventTypes: z.array(z.string()).min(1),
    extraHeaders: z.record(z.string().regex(/^[A-Za-z0-9-]{1,64}$/), z.string().max(500)).default({}),
  })
  .strict();
export type CreateWebhookBody = z.infer<typeof CreateWebhookBody>;

function privateAddress(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h === "::1" || h === "0.0.0.0") return true;
  if (isIP(h) === 4) {
    const [a = 0, b = 0] = h.split(".").map(Number);
    return a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a === 0;
  }
  return isIP(h) === 6 && (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80"));
}

/** Every rule of a new subscription at once (DEV-18 and section 9 "Notice address reaches the inside network"). */
export function webhookProblems(body: CreateWebhookBody): Array<{ path: string; problem: string }> {
  const out: Array<{ path: string; problem: string }> = [];
  let url: URL | null = null;
  try {
    url = new URL(body.endpointUrl);
  } catch {
    out.push({ path: "/endpointUrl", problem: "not an address" });
  }
  if (url !== null && url.protocol !== "https:") out.push({ path: "/endpointUrl", problem: "https only" });
  if (url !== null && privateAddress(url.hostname)) out.push({ path: "/endpointUrl", problem: "an address of the inside network" });
  body.eventTypes.forEach((t, i) => {
    if (!NOTICE_EVENTS.includes(t)) out.push({ path: `/eventTypes/${i}`, problem: `unknown event type ${t} (developer-platform.md 7.2)` });
  });
  const names = Object.keys(body.extraHeaders);
  if (names.length > DEV_WEBHOOK_HEADERS_MAX) out.push({ path: "/extraHeaders", problem: `at most ${DEV_WEBHOOK_HEADERS_MAX} headers` });
  for (const n of names) if (RESERVED_HEADERS.includes(n.toLowerCase())) out.push({ path: `/extraHeaders/${n}`, problem: "a reserved header name" });
  return out;
}

/** The signing secret of a subscription and the verification challenge (random, shown once). */
export function newSigningSecret(): string {
  return `whsec_${randomBytes(32).toString("hex")}`;
}
export function newChallenge(): string {
  return randomBytes(24).toString("hex");
}

/** X-Tramp-Signature: HMAC-SHA256 of the raw body with the subscription secret, hex (DEV-20). */
export function signatureOf(secret: string, rawBody: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

const ID_VALUE = /^[a-z]{2,6}_[0-9a-z]{6,40}$/;

/** The values of a contract enum field (through .optional()), or none. */
function optionsOf(field: unknown): string[] {
  let f = field as { options?: unknown; unwrap?: () => unknown } | undefined;
  for (let i = 0; i < 3 && f !== undefined && !Array.isArray(f.options) && typeof f.unwrap === "function"; i++) f = f.unwrap() as typeof f;
  return Array.isArray(f?.options) ? (f.options as string[]) : [];
}

/**
 * The kinds a notice may name: the subject types the contract lists (Notice, SyncItem, BudgetLink, Coding, PoMatch,
 * PaymentOrder). A fixed list, never free text: a lowercase name is not a kind.
 */
export const SUBJECT_KINDS: ReadonlySet<string> = new Set(
  [V2.Notice, V2.SyncItem, V2.BudgetLink, V2.Coding, V2.PoMatch, PaymentOrder].flatMap((s) => optionsOf((s.shape as Record<string, unknown>).subjectType)),
);
const isIdKey = (k: string): boolean => k === "id" || k.endsWith("Id");
const isKindKey = (k: string): boolean => k === "type" || k.endsWith("Type");

/**
 * A developer notice's object holds ids and kinds only (CORE-SEAMS-V2 "Developer notices", approvals.md APR-53): a key
 * ending in Id holds an id, a key ending in Type a kind of SUBJECT_KINDS. Anything else (a name, an amount) is refused.
 */
export function noticeObjectProblems(object: Record<string, unknown>): Array<{ path: string; problem: string }> {
  const entries = Object.entries(object);
  if (entries.length === 0) return [{ path: "/object", problem: "a notice names at least one id" }];
  return entries
    .filter(([k, v]) => !(typeof v === "string" && ((isIdKey(k) && ID_VALUE.test(v)) || (isKindKey(k) && SUBJECT_KINDS.has(v)))))
    .map(([k]) => ({ path: `/object/${k}`, problem: "ids (a key ending in Id) and listed kinds (a key ending in Type) only: never a name or an amount" }));
}

/** The ids of a stored notice object, as a delivery's answer shows them. */
export function objectIdsOf(object: unknown): Record<string, string> {
  if (object === null || typeof object !== "object" || Array.isArray(object)) return {};
  return Object.fromEntries(Object.entries(object).filter((e): e is [string, string] => isIdKey(e[0]) && typeof e[1] === "string" && ID_VALUE.test(e[1])));
}
