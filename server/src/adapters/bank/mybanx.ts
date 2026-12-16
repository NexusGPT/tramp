import { Money } from "@tramp/contracts";
import { z } from "zod";
import type { BankMovement } from "../../ports/index.js";
import { printedIban, structuredReference } from "./iban.js";

/**
 * MyBanx's own shapes (evidence/mybanx/swagger-v2.json, components.schemas myBanks.API.DTO.*), reduced to the
 * fields tramp reads. Loose objects: a field MyBanx adds later is ignored, a field tramp needs that is missing
 * or mistyped fails the page at the boundary.
 */
const DateTimeText = z.string().min(10);

export const MybanxTransaction = z.looseObject({
  id: z.string(),
  sequence: z.number().int().describe("Unique within the bank account; lower = newer. MyBanx's `id` is 'subject to change'."),
  amount: z.number(),
  balanceBefore: z.number(),
  balanceAfter: z.number(),
  currency: z.string().nullish(),
  counterpartReference: z.string().nullish(),
  counterpartName: z.string().nullish(),
  description: z.string().nullish(),
  remittanceStructuredRef: z.string().nullish(),
  remittanceUnstructured: z.string().nullish(),
  dateCreated: DateTimeText,
  dateExecution: DateTimeText.nullish(),
  dateValue: DateTimeText.nullish(),
});
export type MybanxTransaction = z.infer<typeof MybanxTransaction>;
export const MybanxTransactionPage = z.array(MybanxTransaction);

export const MybanxBankAccount = z.looseObject({
  id: z.string(),
  account: z.string().describe("IBAN or BBAN."),
  currency: z.string(),
  validUntil: DateTimeText.nullish(),
});
export const MybanxBankAccounts = z.array(MybanxBankAccount);

export const MybanxBalance = z.looseObject({ amount: z.number() });

export const MybanxPaymentResponse = z.looseObject({
  id: z.string(),
  url: z.string().nullish(),
  qrCode: z.string().nullish(),
});

const BRUSSELS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Brussels",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * A MyBanx date-time → the Brussels calendar date and, when the bank gave one, the time.
 * Midnight (with or without an offset) is a bank date without a time: its date is taken as written.
 */
export function brusselsDateTime(text: string): { date: string; time: string | null } | null {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(text.trim());
  if (match === null || match[1] === undefined) return null;
  const [, date, hh = "00", mm = "00", ss = "00", offset] = match;
  if (hh === "00" && mm === "00" && ss === "00") return { date, time: null };
  if (offset === undefined) return { date, time: `${hh}:${mm}` };
  const instant = new Date(text.trim());
  if (Number.isNaN(instant.getTime())) return null;
  const parts = Object.fromEntries(BRUSSELS.formatToParts(instant).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Whole cents of a MyBanx decimal amount (1731.4 → 173140). */
export function centsOf(amount: number): number {
  return Math.round(Math.abs(amount) * 100);
}

export type MapResult = { ok: true; movement: BankMovement; warning: string | null } | { ok: false; why: string };

/**
 * One MyBanx transaction → the movement tramp stores (contracts Movement, before tramp gives it an id).
 * - bankId = MyBanx `sequence`: unique per account, which the movement table's unique (account, bank id) needs.
 * - direction = the sign of `amount` (negative = money left the account) [inferred from the description of
 *   balanceBefore/balanceAfter; confirmed on the first real page]. A disagreement with the balances is warned.
 * - a currency other than EUR is refused, never converted (docs/CONTRACT.md "## Money").
 */
export function toBankMovement(tx: MybanxTransaction, accountIban: string): MapResult {
  const currency = tx.currency ?? "EUR";
  if (currency !== "EUR") return { ok: false, why: `currency ${currency} refused (version 1 is EUR only)` };
  const when = brusselsDateTime(tx.dateExecution ?? tx.dateValue ?? tx.dateCreated);
  if (when === null) return { ok: false, why: `no readable date (${tx.dateExecution ?? tx.dateValue ?? tx.dateCreated})` };
  const amount = Money.safeParse({ cents: centsOf(tx.amount), currency: "EUR" });
  if (!amount.success) return { ok: false, why: `amount ${tx.amount} is not a money value` };

  const direction: BankMovement["direction"] = tx.amount < 0 ? "out" : "in";
  const delta = tx.balanceAfter - tx.balanceBefore;
  const warning =
    Math.abs(delta) > 0.004 && Math.sign(delta) !== Math.sign(tx.amount)
      ? `sequence ${tx.sequence}: amount ${tx.amount} and balance change ${delta.toFixed(2)} disagree on the direction`
      : null;

  const counterpartyIban = printedIban(tx.counterpartReference);
  const reference =
    structuredReference(tx.remittanceStructuredRef) ?? nonEmpty(tx.remittanceStructuredRef) ?? nonEmpty(tx.remittanceUnstructured) ?? null;
  const counterparty =
    nonEmpty(tx.counterpartName) ?? nonEmpty(tx.description) ?? counterpartyIban ?? nonEmpty(tx.counterpartReference) ?? "Unknown counterparty";

  return {
    ok: true,
    warning,
    movement: {
      bankId: String(tx.sequence),
      bankAccountIban: accountIban,
      date: when.date,
      time: when.time,
      direction,
      amount: amount.data,
      counterparty,
      counterpartyIban,
      reference,
    },
  };
}

function nonEmpty(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null;
  const trimmed = text.trim();
  return trimmed.length === 0 ? null : trimmed;
}
