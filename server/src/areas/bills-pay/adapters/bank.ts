import type { Ports } from "../../../ports/index.js";
import type { Db, OrderRow } from "./postgres.js";
import { setOrder } from "./postgres.js";

export type HandOff =
  | { kind: "bank_link"; url: string }
  | { kind: "copy_details"; beneficiary: string; iban: string; reference: string; amount: { cents: number; currency: string } };

/** The bank did not answer: the order may be at the bank, so it is never cancelled and only its own id is sent again. */
export class BankNoAnswer extends Error {
  constructor(orderId: string, cause: unknown) {
    super(`the bank did not answer for order ${orderId}: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "BankNoAnswer";
  }
}

/**
 * THE one place this part calls the bank (BankPort.createPayment). The order row is already written (ledger before
 * effect); its id is the idempotency key and SEPA's end-to-end id, so a retry of the same order never pays twice.
 *
 * requestedDate (BILL-53, only when the order has one) and instant (BILL-61) ride in the same call (BankPort, master
 * c261fab1); the adapter maps both. `db` is where the order's row is written: a pool, or the caller's transaction.
 *
 * Answers: a bank link → state handed_to_bank_app; a refusal, or a currency the link does not pay → the details to
 * copy, the order handed to the person (handed_to_bank_app, failure_code copy_details, no bank link: live); no answer
 * (a thrown error) → the order keeps its state and its no_answer mark, and BankNoAnswer goes up. An error while the
 * answer is recorded goes up as itself (never as "no answer"); the mark set before the call stays on the row.
 */
export async function handToBank(db: Db, ports: Ports, order: OrderRow, beneficiary: string, log: (line: string) => void): Promise<{ order: OrderRow; handOff: HandOff }> {
  const copy = { kind: "copy_details" as const, beneficiary, iban: order.toIban, reference: order.reference, amount: order.amount };
  if (order.amount.currency !== "EUR") {
    // BankPort pays euros only (version 1's Money): another currency is never sent to the bank link. The order is HANDED to
    // the person to pay in their bank app from the details to copy, a LIVE order (the lead's ruling, 16 Dec): the bill gets
    // no second order until this one is seen on the bank or a person cancels it. Never refused_by_bank.
    const done = await setOrder(db, order.id, { state: "handed_to_bank_app", failureCode: "copy_details", failureText: `handed to the person as details to copy: the bank link pays euros only; this order is in ${order.amount.currency}` });
    return { order: done, handOff: copy };
  }
  const call = {
    idempotencyKey: order.id,
    fromIban: order.fromIban,
    toIban: order.toIban,
    beneficiary,
    amount: { cents: order.amount.cents, currency: "EUR" as const },
    reference: order.reference,
    ...(order.requestedDate === null ? {} : { requestedDate: order.requestedDate }),
    instant: order.instant,
  };
  // Marked BEFORE the call: from here the order may be at the bank. If the bank does not answer, or its answer cannot
  // be recorded below, the mark stays: the order is never cancelled and only its own id is ever sent again.
  await setOrder(db, order.id, { failureCode: "no_answer", failureText: "sent to the bank; its answer is not recorded yet" });
  let answer: Awaited<ReturnType<Ports["bank"]["createPayment"]>>;
  try {
    answer = await ports.bank.createPayment(call);
  } catch (e) {
    log(`bills-pay ${order.id}: the bank did not answer; the order stays ${order.state}, marked, for a retry of the same id: ${e instanceof Error ? e.message : String(e)}`);
    await setOrder(db, order.id, { failureText: `the bank did not answer: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500) });
    throw new BankNoAnswer(order.id, e);
  }
  if (answer.kind === "bank_link" && !/^https:\/\//i.test(answer.url)) answer = { kind: "refused", why: `the bank's link is not https: ${answer.url.slice(0, 80)}` };
  if (answer.kind === "bank_link") {
    const done = await setOrder(db, order.id, { state: "handed_to_bank_app", bankLink: answer.url, failureCode: null, failureText: null });
    return { order: done, handOff: { kind: "bank_link", url: answer.url } };
  }
  // once the details to copy are shown, the order is LIVE whatever caused them (the lead's ruling, 16 Dec): the person
  // may pay it by hand, so the bill gets no second order until the bank shows it or a person cancels it
  log(`bills-pay ${order.id}: the bank refused the payment; handed to the person as details to copy: ${answer.why}`);
  const done = await setOrder(db, order.id, { state: "handed_to_bank_app", failureCode: "copy_details", failureText: `handed to the person as details to copy: the bank refused (${answer.why})`.slice(0, 500) });
  return { order: done, handOff: copy };
}
