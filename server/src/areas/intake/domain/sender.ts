/**
 * The sender rule of a receipts or pay-backs address (extension.md section 7, H2): the email counts only from a
 * person of the organisation (their tramp email, or a verified sender address of notifications.md), and only when
 * the receiving mailbox's own check of the sender passed (`Authentication-Results` shows dmarc=pass or spf=pass).
 */
export type SenderVerdict = "accepted" | "refused_unknown_sender" | "refused_not_authenticated";

/** True when the receiving mailbox's own header says DMARC or SPF passed, and DMARC did not fail. */
export function senderAuthenticated(authenticationResults: string | null): boolean {
  if (authenticationResults === null) return false;
  const text = authenticationResults.toLowerCase();
  if (/\bdmarc=(fail|none|temperror|permerror)\b/.test(text)) return false;
  return /\bdmarc=pass\b/.test(text) || /\bspf=pass\b/.test(text);
}

/** The verdict of one email: unknown sender first (a stranger learns nothing), then the authentication. */
export function senderVerdict(input: { from: string; knownAddresses: ReadonlySet<string>; authenticationResults: string | null }): SenderVerdict {
  if (!input.knownAddresses.has(input.from.trim().toLowerCase())) return "refused_unknown_sender";
  if (!senderAuthenticated(input.authenticationResults)) return "refused_not_authenticated";
  return "accepted";
}
