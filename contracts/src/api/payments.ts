import { z } from "zod";
import { Iban, IsoDate, Money } from "../primitives.js";
import { PaymentOrder } from "../stores.js";
import { Money as OwnMoney } from "../v2/money.js";

/** Parts one bill may be paid in (docs/spec/bill-pay.md section 7 PARTIAL_PAYMENTS_MAX). */
export const PARTIAL_PAYMENTS_MAX = 20;

/**
 * Pay an approved bill: tramp creates the payment through the bank connector; the person approves it in the bank's app.
 * Every field is optional: an empty body pays the whole amount to pay today by SEPA, as version 1 did.
 * - parts: the bill paid in 1 to PARTIAL_PAYMENTS_MAX orders, each with its amount and date; their sum may not exceed
 *   the bill's amount to pay (`invalid`). A part dated today goes to the bank now; a later one waits for its date.
 * - instant: SEPA Instant instead of standard SEPA (BILL-61).
 * - tellSupplier: a remittance advice is drafted for the supplier once the order is seen on the bank (BILL-64).
 * - requestedDate: the transfer's requested execution date, today or later (BILL-53); ignored when parts carry dates.
 * A bill in another currency is paid in that currency (the bank pays the invoice's currency): parts are in the bill's
 * currency, and every amount Pay answers is the order's own amount and currency, never a euro value.
 */
export const CreatePaymentOrderBody = z
  .object({
    parts: z
      .array(z.object({ amount: OwnMoney, date: IsoDate }).strict())
      .min(1)
      .max(PARTIAL_PAYMENTS_MAX)
      .optional(),
    instant: z.boolean().optional(),
    tellSupplier: z.boolean().optional(),
    requestedDate: IsoDate.optional(),
  })
  .strict();
/** A payment order as Pay answers it: version 1's record, its amount the order's OWN amount and currency (what the bank pays). */
export const PaidOrder = PaymentOrder.extend({
  amount: OwnMoney.describe("The order's own amount and currency: the bill's currency, what the bank pays. Never a euro value of a foreign bill."),
});
/** The euro figure shown beside a foreign order: the CONVERTED value, and it says so. */
export const EuroValue = z
  .object({
    amount: Money.describe("The order's amount converted to euros at the ECB rate of the bill's date (the last rate published on or before it, within 7 days)."),
    rateDate: IsoDate.describe("The publication date of the rate used."),
    converted: z.literal(true).describe("Always true: this is a converted figure, not what the bank pays."),
  })
  .strict();
export const CreatePaymentOrderResponse = z
  .object({
    paymentOrder: PaidOrder,
    handOff: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("bank_link"), url: z.url() }).strict(),
      z
        .object({
          kind: z.literal("copy_details").describe("The bank refused the payment, or its link does not pay this currency: the screen shows the details to copy."),
          beneficiary: z.string(),
          iban: Iban,
          reference: z.string(),
          amount: OwnMoney.describe("The amount to pay, in the bill's own currency."),
        })
        .strict(),
      z
        .object({
          kind: z.literal("waiting_release").describe("A release policy applies: no bank call until its approval flow is approved (BILL-51)."),
          flowId: z.string(),
        })
        .strict(),
      z
        .object({
          kind: z.literal("scheduled").describe("A part dated later: it goes to the bank on its date."),
          date: IsoDate,
        })
        .strict(),
    ]),
    parts: z.array(PaidOrder).optional().describe("Every order made, in part order, when the body named parts."),
    euroValue: EuroValue.nullable()
      .optional()
      .describe("For an order not in euros: its converted euro value, which says so; null when no ECB rate is known for the bill's date. Absent for a euro order."),
  })
  .strict();

/**
 * GET /payments/done (open): where the bank sends the person back after they approve a payment in their bank's
 * app (MyBanx CreatePayment.redirectURL = TRAMP_PUBLIC_URL + "/payments/done"). A small HTML page in French,
 * Dutch and English: "Your payment is with your bank. You can go back to tramp." It reads no session and
 * holds no data about the payment: the bank may add its own query parameters, which the page ignores. Served by api-payments.
 */
export const PaymentReturnPage = z.string().describe("An HTML page (text/html): the payment is with the bank; go back to tramp.");
