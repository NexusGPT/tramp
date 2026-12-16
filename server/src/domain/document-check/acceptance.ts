import type { DocumentCheck, Money, ReadMoney } from "@tramp/contracts";

type Detail = DocumentCheck["differs"][number];

/**
 * Which differences a person may accept as a document mistake ("Accept and match").
 * Sources: the rule that every detail must match (a document is accepted only when amount,
 * supplier, date and payment reference match) and PRD movie 1 step 9: "One differs: the person sees both values
 * and corrects". Review round 1, issue I5f2941: a document matching 1 of 4 details was accepted as proof.
 * - A differing supplier or total is never accepted: that document is another bill, or the wrong amount.
 * - At most ONE detail may differ (date or reference), and the person must name it.
 * - An unreadable document differs on all four details: it is never accepted (the phone offers Retake only).
 */
export const NEVER_ACCEPTED: readonly Detail[] = ["supplier", "total"];
export const MAX_ACCEPTED_DIFFERENCES = 1;

/** Why a match is refused, per detail, in the person's words; empty when the match may be written. */
export interface MatchRefusal {
  detail: Detail;
  problem: string;
}

export function matchRefusals(check: Pick<DocumentCheck, "differs">, accepted: readonly Detail[]): MatchRefusal[] {
  const differs = check.differs;
  const never = differs.filter((d) => NEVER_ACCEPTED.includes(d));
  if (never.length > 0) {
    return never.map((d) => ({ detail: d, problem: `${d} differs: a document with another ${d} is never accepted; retake it or ask the supplier` }));
  }
  if (differs.length > MAX_ACCEPTED_DIFFERENCES) {
    return differs.map((d) => ({ detail: d, problem: `${d} differs: ${differs.length} details differ, and only one may be accepted as a document mistake` }));
  }
  return differs.filter((d) => !accepted.includes(d)).map((d) => ({ detail: d, problem: `${d} differs and is not accepted` }));
}

/**
 * Confirming a candidate tramp proposed (one document, or two or three that together make the payment): its
 * documents' totals must add up to the payment's amount to the cent. The rule:
 * an "uncertain" pair whose amount differs (C29, up to EUR 1.00) is refused too; docs/BUILD-PLAN.md: a document
 * reading EUR 1,731.39 against the EUR 1,731.40 payment "must answer 'the total differs' and write no match".
 * A total that was not read counts as different. Totals in another currency than the payment's add up only against the
 * bank's original amount in THAT currency (multi-entity.md rule 8); a converted sum is never equal, nor a mix.
 */
export function candidateTotalEqual(totals: readonly (ReadMoney | null)[], payment: Money, originalAmount: ReadMoney | null = null): boolean {
  if (totals.length === 0 || totals.some((t) => t === null)) return false;
  const target = totals.every((t) => t?.currency === payment.currency) ? payment : originalAmount;
  if (target === null || totals.some((t) => t?.currency !== target.currency)) return false;
  return totals.reduce((sum, t) => sum + (t?.cents ?? 0), 0) === target.cents;
}

/** May the person accept this check at all ("Accept and match" shown)? False on a match too: nothing to accept. */
export function canAcceptDifferences(check: Pick<DocumentCheck, "differs">): boolean {
  return check.differs.length > 0 && matchRefusals(check, check.differs).length === 0;
}
