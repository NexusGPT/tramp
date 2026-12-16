/**
 * Which platform credential serves a mailbox or a bank account. Built by server-core from the connection
 * records (`platformLinkOf`, server/src/ports/connections.ts); every live mail or bank call names the credential
 * it gets here. null = this mailbox or account has no usable link: the call refuses, it NEVER falls back to
 * another credential of the organisation.
 */
export interface PlatformLink {
  provider: "outlook" | "gmail" | "belfius" | "bnp_paribas_fortis" | "kbc" | "ing";
  credentialId: string;
  /** Outlook shared mailbox: its owner's id or address; null otherwise. */
  sharedMailboxUserId: string | null;
}
export interface ConnectionDirectory {
  mailbox(address: string): Promise<PlatformLink | null>;
  bankAccount(iban: string): Promise<PlatformLink | null>;
}
