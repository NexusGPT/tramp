import type { IsoDate, Money } from "@tramp/contracts";
import type { BankMovement, BankPort } from "../../ports/index.js";
import { FAKE_BALANCES, FAKE_FEED } from "./fake-feed.js";
import { compactIban } from "./iban.js";

type CreatePaymentInput = Parameters<BankPort["createPayment"]>[0];
type CreatePaymentAnswer = Awaited<ReturnType<BankPort["createPayment"]>>;

/** One payment the fake was asked to create; the fake pays nothing. */
export interface FakePaymentRequest extends CreatePaymentInput {
  answer: CreatePaymentAnswer;
}

/**
 * The fake bank (TRAMP_BANK_MODE=fake, the default). It holds an in-memory account book and records every
 * payment request. Beyond BankPort it lets a test or the seed add movements and read the payment requests.
 */
export interface FakeBank extends BankPort {
  /** Adds movements to the account book (a test, or the seed lane's own list). */
  add(movements: readonly BankMovement[]): void;
  /** Every distinct payment request, in the order received. A retry with the same idempotencyKey is not a second one. */
  paymentRequests(): FakePaymentRequest[];
  /** Makes the next createPayment calls answer 'refused' with this reason (null restores approval links). */
  refusePaymentsWith(why: string | null): void;
}

export interface FakeBankOptions {
  feed?: readonly BankMovement[];
  balances?: Readonly<Record<string, Money>>;
}

export function createFakeBank(options: FakeBankOptions = {}): FakeBank {
  const book: BankMovement[] = [];
  const seen = new Set<string>();
  const balances = new Map<string, Money>();
  for (const [iban, money] of Object.entries(options.balances ?? FAKE_BALANCES)) balances.set(compactIban(iban), money);
  const requests = new Map<string, FakePaymentRequest>();
  let refusal: string | null = null;

  const add = (movements: readonly BankMovement[]): void => {
    for (const m of movements) {
      // (account, bankId) is unique at the bank as in the movement table: a repeated id is the same movement.
      const key = `${compactIban(m.bankAccountIban)}|${m.bankId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      book.push({ ...m, amount: { ...m.amount } });
    }
  };
  add(options.feed ?? FAKE_FEED);

  return {
    describe: () => ({ state: "fake", note: `invented account book, ${book.length} movements; pays nothing` }),

    listMovements: async ({ iban, since }: { iban: string; since: IsoDate }) => {
      const account = compactIban(iban);
      return book
        .filter((m) => compactIban(m.bankAccountIban) === account && m.date >= since)
        .sort((a, b) => (a.date === b.date ? (a.time ?? "").localeCompare(b.time ?? "") : a.date.localeCompare(b.date)))
        .map((m) => ({ ...m, amount: { ...m.amount } }));
    },

    balance: async ({ iban }: { iban: string }) => {
      const money = balances.get(compactIban(iban));
      return money === undefined ? null : { ...money };
    },

    createPayment: async (input: CreatePaymentInput) => {
      // Ledger before effect: the request is recorded under its key first; a retry replays the first answer.
      const earlier = requests.get(input.idempotencyKey);
      if (earlier !== undefined) return earlier.answer;
      const answer: CreatePaymentAnswer =
        refusal === null
          ? { kind: "bank_link", url: `https://bank.example/approve/${input.idempotencyKey}`, bankPaymentId: `fake-pay-${requests.size + 1}` }
          : { kind: "refused", why: refusal };
      requests.set(input.idempotencyKey, { ...input, amount: { ...input.amount }, answer });
      return answer;
    },

    add,
    paymentRequests: () => [...requests.values()].map((r) => ({ ...r, amount: { ...r.amount } })),
    refusePaymentsWith: (why: string | null) => {
      refusal = why;
    },
  };
}

/** True when a BankPort is the fake (tests reach paymentRequests() through ports.bank with it). */
export function isFakeBank(port: BankPort): port is FakeBank {
  return "paymentRequests" in port && typeof port.paymentRequests === "function";
}
