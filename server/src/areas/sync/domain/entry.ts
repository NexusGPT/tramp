import type { EntryDraft } from "../../../adapters/accounting/port.js";
import type { Subject } from "../adapters/subject-store.js";
import type { SettingRow } from "../adapters/setting-store.js";
import { decimalOf, missingAccountReason, referenceOf, remoteRefOf } from "./rules.js";

/** What one subject becomes: an entry to push, or a skip with the reason the screen shows (SYNC-02, SYNC-05). */
export type Planned = { kind: "entry"; entry: EntryDraft } | { kind: "skip"; reason: string } | { kind: "off" };

/**
 * One entry per subject (SYNC-04): header (supplier, date, reference "tramp <movement id>", memo), one line per coding
 * with its ledger account and amount. Amounts are summed in integer cents and written as decimal text, so €0.10 and
 * €0.20 lines make an entry of exactly 0.30 (SYNC-HR-03). A kind switched off sends nothing and is not listed.
 * `counterRef` is the external_ref of the setting's card or bank account (a field_option of the chart), or null.
 */
export function planEntry(subject: Subject, setting: SettingRow, date: string, counterRef: string | null): Planned {
  if (!setting.enabled) return { kind: "off" };
  if (subject.amountCents === 0) return { kind: "skip", reason: "A zero amount does not sync" };
  const missing = missingAccountReason(subject.kind, setting.accounts);
  if (missing !== null) return { kind: "skip", reason: missing };
  // "Never add two currencies": every line is in the payment's own currency, else nothing is summed or sent.
  if (subject.lines.some((l) => l.currency !== subject.currency)) return { kind: "skip", reason: `The lines are not all in ${subject.currency}` };
  const noAccount = subject.lines.find((l) => l.accountRef === null);
  if (noAccount) return { kind: "skip", reason: "Set the ledger account of every line" };
  const total = subject.lines.reduce((sum, l) => sum + Math.abs(l.amountCents), 0);
  if (total !== Math.abs(subject.amountCents)) {
    return { kind: "skip", reason: `The lines total ${decimalOf(total, subject.currency)}, the payment ${decimalOf(Math.abs(subject.amountCents), subject.currency)}` };
  }
  const memo = [subject.counterparty, subject.reference].filter((x) => x && x.length > 0).join(" · ");
  return {
    kind: "entry",
    entry: {
      entryKind: setting.entryKind,
      reference: referenceOf(subject.movementId),
      date,
      currency: subject.currency,
      amount: decimalOf(total, subject.currency),
      direction: subject.direction,
      partnerName: subject.counterparty.length > 0 ? subject.counterparty : null,
      memo: memo.length > 0 ? memo : null,
      journalRef: setting.journalId,
      counterAccountRef: remoteRefOf(counterRef),
      lines: subject.lines.map((l) => ({ amount: decimalOf(Math.abs(l.amountCents), l.currency), accountRef: remoteRefOf(l.accountRef), memo: l.memo ?? memo ?? null, subjectId: l.subjectId })),
    },
  };
}
