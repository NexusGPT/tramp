import type { IsoDate, Money } from "@tramp/contracts";
import type { Described } from "./connectors.js";

/** A movement as the bank reports it, before tramp gives it an id. */
export interface BankMovement {
  bankId: string;
  bankAccountIban: string;
  date: IsoDate;
  time: string | null;
  direction: "out" | "in";
  amount: Money;
  counterparty: string;
  counterpartyIban: string | null;
  reference: string | null;
  /** The parts the matching rules need (contract Movement). Absent = the adapter does not read it yet = null. */
  structuredReference?: string | null;
  freeText?: string | null;
  bankTransactionCode?: string | null;
  executionDate?: IsoDate | null;
}

export interface BankPort extends Described {
  /** Movements of one account booked on or after `since`. */
  listMovements(input: { iban: string; since: IsoDate }): Promise<BankMovement[]>;
  /** Current balance, or null when the bank does not say. */
  balance(input: { iban: string }): Promise<Money | null>;
  /**
   * Creates ONE payment the person approves in their bank's app. `idempotencyKey` = the payment order id, at most
   * 35 characters by its schema: the adapter sends it unchanged as the Idempotency-Key AND as SEPA's end2EndId.
   * MyBanx's other required fields are the adapter's, never a use case's: senderEmail = MYBANX_SENDER_EMAIL,
   * redirectURL = TRAMP_PUBLIC_URL + "/payments/done", isInstant = false (version 1), dynamicFields =
   * { trampPaymentOrderId }. Without a sender email or a public URL every payment answers `refused`.
   */
  createPayment(input: {
    idempotencyKey: string;
    fromIban: string;
    toIban: string;
    beneficiary: string;
    amount: Money;
    reference: string;
    /** SEPA requested execution date (BILL-53); absent: as soon as possible. */
    requestedDate?: IsoDate;
    /** SEPA instant transfer (BILL-61); absent: a standard transfer. The adapter maps both. */
    instant?: boolean;
  }): Promise<{ kind: "bank_link"; url: string; bankPaymentId: string } | { kind: "refused"; why: string }>;
}
