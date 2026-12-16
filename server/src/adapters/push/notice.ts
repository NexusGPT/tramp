import { BillId, DevicesApi, IsoDate, Money, MovementId, formatEuro } from "@tramp/contracts";
import { z } from "zod";
import type { PushNotice } from "../../ports/index.js";

/**
 * The shape every notice must have before any adapter (fake or Apple) accepts it.
 * A notice carries ids only, never a key (capability contract CC31). A malformed notice is a defect of the
 * caller: it is refused with an Error, never recorded and never sent.
 */
const PushToken = DevicesApi.RegisterDeviceBody.shape.pushToken;

export const NOTICE_TITLE_MAX = 100;
export const NOTICE_BODY_MAX = 300;
const SUPPLIER_MAX = 80;

const NoticeSchema = z
  .object({
    deviceTokens: z.array(PushToken),
    title: z.string().trim().min(1).max(NOTICE_TITLE_MAX),
    body: z.string().trim().min(1).max(NOTICE_BODY_MAX),
    target: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("movement"), movementId: MovementId }).strict(),
      z.object({ kind: z.literal("bill"), billId: BillId }).strict(),
    ]),
  })
  .strict();

/** Checks a notice; returns a deep copy the adapter may keep. Throws with every wrong field named. */
export function checkedNotice(notice: PushNotice): PushNotice {
  const parsed = NoticeSchema.safeParse(notice);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => `${i.path.join(".") || "notice"}: ${i.message}`).join("; ");
    throw new Error(`push notice refused: ${fields}`);
  }
  return structuredClone(parsed.data);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 2026-10-17 → "17 Oct 2026". The date is already a Brussels calendar date: no time zone math. */
export function displayDate(date: string): string {
  const iso = IsoDate.parse(date);
  const [year, month, day] = iso.split("-");
  const name = MONTHS[Number(month) - 1];
  if (year === undefined || name === undefined || day === undefined) throw new Error(`push notice refused: date ${iso}`);
  return `${Number(day)} ${name} ${year}`;
}

function shortSupplier(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (clean.length === 0) throw new Error("push notice refused: supplier is empty");
  return clean.length <= SUPPLIER_MAX ? clean : `${clean.slice(0, SUPPLIER_MAX - 1)}…`;
}

/**
 * PRD loop 1, step 5: "The centre's responsible person gets a notification on the iPhone: supplier, amount,
 * date, 'document missing'." The deep link is the payment (movement) id: tapping opens Payment.
 * Example: "Garage Nordique · €1,731.40 · paid 17 Oct 2026 · document missing".
 */
export function documentMissingNotice(input: {
  deviceTokens: readonly string[];
  supplier: string;
  amount: Money;
  paidOn: string;
  movementId: string;
}): PushNotice {
  const amount = Money.parse(input.amount);
  return checkedNotice({
    deviceTokens: [...input.deviceTokens],
    title: "Document missing",
    body: `${shortSupplier(input.supplier)} · ${formatEuro(amount)} · paid ${displayDate(input.paidOn)} · document missing`,
    target: { kind: "movement", movementId: input.movementId },
  });
}
