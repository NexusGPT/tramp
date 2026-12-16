import { ApiFailure } from "../../ports/index.js";

/**
 * The rules of paying bills that need no database (docs/spec/bill-pay.md sections 3, 5 and 7). Each throws the
 * contract's code with a message a person can act on.
 */

export interface Part {
  amount: { cents: number; currency: string };
  date: string;
}

/** BILL-53: a requested execution date is today or later (both YYYY-MM-DD in Europe/Brussels). */
export function checkRequestedDate(date: string, today: string, field = "requestedDate"): void {
  if (date < today) {
    throw new ApiFailure("invalid", `the requested date ${date} is before today (${today})`, { fields: [{ path: `body/${field}`, problem: "before today" }] });
  }
}

/**
 * Section 5, registry part 4: the live orders of a bill never exceed its amount to pay. `already` is what live orders
 * hold now; `asked` the new orders. Every part is in the bill's currency and dated today or later.
 */
export function checkParts(input: { parts: Part[]; currency: string; amountToPay: number; already: number; today: string }): number {
  let sum = 0;
  input.parts.forEach((p, i) => {
    if (p.amount.currency !== input.currency) {
      throw new ApiFailure("invalid", `part ${i + 1} is in ${p.amount.currency}, the bill in ${input.currency}`, { fields: [{ path: `body/parts/${i}/amount/currency`, problem: "not the bill's currency" }] });
    }
    if (p.amount.cents <= 0) throw new ApiFailure("invalid", `part ${i + 1} is zero`, { fields: [{ path: `body/parts/${i}/amount/cents`, problem: "zero" }] });
    checkRequestedDate(p.date, input.today, `parts/${i}/date`);
    sum += p.amount.cents;
  });
  const left = input.amountToPay - input.already;
  if (sum > left) {
    throw new ApiFailure("invalid", `the parts add up to ${cents(sum)}, above the ${cents(left)} left to pay on this bill`, { fields: [{ path: "body/parts", problem: "above the amount to pay" }] });
  }
  return sum;
}

/** 123456 → "1,234.56" (the message only; screens format money themselves). */
export function cents(n: number): string {
  const whole = Math.trunc(n / 100).toLocaleString("en-GB");
  return `${whole}.${String(Math.abs(n % 100)).padStart(2, "0")}`;
}

/** The order is handed to the bank now when its date is today (or none), else it waits for its date ('prepared'). */
export function startsToday(date: string | null, today: string): boolean {
  return date === null || date <= today;
}

/** BILL-64: the lines of a remittance advice, in this order. The end-to-end id is the order id, as the bank got it. */
export function remittanceLines(o: { entityName: string; supplier: string; billNumber: string; amount: { cents: number; currency: string }; paidOn: string; orderId: string; movementId: string | null; reference: string }): Array<[string, string]> {
  return [
    ["From", o.entityName],
    ["To", o.supplier],
    ["Bill", o.billNumber],
    ["Amount", `${o.amount.currency} ${cents(o.amount.cents)}`],
    ["Date", o.paidOn],
    ["Reference", o.reference],
    ["End-to-end id", o.orderId],
    ["Bank movement id", o.movementId ?? "not seen on the bank yet"],
  ];
}

export interface OutsidePaymentLine {
  line: number;
  supplier: string;
  paidOn: string;
  cents: number;
  currency: string;
  kind: string | null;
}

/**
 * The outside-payments CSV of a fee form (BILL-80's import): one payment per line, `supplier;paid on;amount;kind`,
 * separator `;` or `,`, an optional first line of headers, amount `1234.56` or `1234,56` with an optional currency
 * code before it (default EUR). Every refused line is named; nothing is written when one line is wrong.
 */
export function parseOutsidePayments(csv: string, year: number, maxLines: number): OutsidePaymentLine[] {
  const rows = csv.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  if (rows.length > 0 && /supplier/i.test(rows[0]!)) rows.shift();
  if (rows.length === 0) throw new ApiFailure("invalid", "the file holds no payment line", { fields: [{ path: "body/csv", problem: "empty" }] });
  if (rows.length > maxLines) throw new ApiFailure("invalid", `the file holds ${rows.length} lines, at most ${maxLines}`, { fields: [{ path: "body/csv", problem: "too many lines" }] });
  const problems: Array<{ path: string; problem: string }> = [];
  const out: OutsidePaymentLine[] = [];
  rows.forEach((row, i) => {
    const n = i + 1;
    const cells = row.includes(";") ? row.split(";") : row.split(",");
    const [supplier, paidOn, amountText, kind] = cells.map((c) => c.trim());
    const amount = /^([A-Z]{3})?\s*(\d+)(?:[.,](\d{1,2}))?$/.exec(amountText ?? "");
    if (!supplier) problems.push({ path: `body/csv/${n}`, problem: "no supplier" });
    else if (!paidOn || !/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) problems.push({ path: `body/csv/${n}`, problem: "the date is not YYYY-MM-DD" });
    else if (Number(paidOn.slice(0, 4)) !== year) problems.push({ path: `body/csv/${n}`, problem: `paid in ${paidOn.slice(0, 4)}, not ${year}` });
    else if (amount === null) problems.push({ path: `body/csv/${n}`, problem: "the amount is not a number" });
    else out.push({ line: n, supplier, paidOn, cents: Number(amount[2]) * 100 + Number((amount[3] ?? "0").padEnd(2, "0")), currency: amount[1] ?? "EUR", kind: kind || null });
  });
  if (problems.length > 0) throw new ApiFailure("invalid", `${problems.length} line(s) of the file are refused; nothing was written`, { fields: problems });
  return out;
}

// ------------------------------------------------------------------ dates of a bill series (BILL-57)

/** YYYY-MM-DD plus n calendar days (n may be negative). */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** YYYY-MM-DD plus n months, on `day` (the series' day of the month), clamped to the month's last day. */
function addMonths(date: string, n: number, day: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + n;
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/** The next payment date of a series after `date` (bill_series.frequency: weekly, monthly_on_day, quarterly, yearly). */
export function nextPaymentDate(date: string, frequency: string, day: number): string {
  if (frequency === "weekly") return addDays(date, 7);
  if (frequency === "quarterly") return addMonths(date, 3, day);
  if (frequency === "yearly") return addMonths(date, 12, day);
  return addMonths(date, 1, day);
}
