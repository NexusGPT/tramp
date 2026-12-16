/**
 * BILL-82: the 281.50 kind of a payment, proposed per ledger account, rule first, AI second (bill-pay.md section 2,
 * row 105; FEE_FORM_BOXES "follows the official form, to be checked").
 */
export const FEE_FORM_KINDS = ["fees", "commissions", "benefits", "costs"] as const;
export type FeeFormKind = (typeof FEE_FORM_KINDS)[number];

/** An organisation's rule: payments coded to an account starting with `account` are of `kind`. */
export interface KindRule {
  account: string;
  kind: FeeFormKind;
}

export interface KindProposal {
  kind: FeeFormKind;
  source: "rule" | "ai";
}

/**
 * The proposed kind of one payment: the rule whose account is the longest start of the payment's account wins; with
 * no rule, the AI's kind (null when no AI ran or it gave none); with neither, no proposal.
 */
export function proposeKind(input: { accountCode: string | null; rules: readonly KindRule[]; ai: { kind: FeeFormKind } | null }): KindProposal | null {
  const code = input.accountCode?.trim() ?? "";
  if (code !== "") {
    const matching = input.rules.filter((r) => r.account !== "" && code.startsWith(r.account));
    const best = matching.sort((a, b) => b.account.length - a.account.length)[0];
    if (best) return { kind: best.kind, source: "rule" };
  }
  return input.ai ? { kind: input.ai.kind, source: "ai" } : null;
}
