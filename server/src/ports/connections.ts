import type { Connection } from "@tramp/contracts";
import type { ConnectionDirectory, PlatformLink } from "./platform-link.js";

/**
 * From a connection record to the platform credential that serves it (docs/CONTRACT-DELTAS.md 12: each
 * mailbox and bank link keeps its own Nexus credential id, never a fallback).
 * A link is usable only when it is connected (or ends soon) AND names its own credential. Anything else is
 * null, and the live adapter refuses the call: it never picks another credential of the organisation.
 */
export function platformLinkOf(connection: Connection): PlatformLink | null {
  if (connection.state !== "connected" && connection.state !== "ends_soon") return null;
  if (connection.nexusCredentialId === null || connection.nexusCredentialId.length === 0) return null;
  return {
    provider: connection.provider,
    credentialId: connection.nexusCredentialId,
    sharedMailboxUserId: connection.kind === "mailbox" ? connection.sharedMailboxUserId : null,
  };
}

const compact = (iban: string): string => iban.replace(/\s+/g, "").toUpperCase();

/**
 * A directory over rows server-core loaded: each connection with its entity's mailbox address.
 * A mailbox matches its entity's address (case ignored) and a `mailbox` connection; a bank account matches a
 * `bank` connection whose bankAccountIban is that account (spaces ignored). Two usable links for one address is
 * a data defect: the directory answers null rather than guess.
 */
export function directoryOf(rows: ReadonlyArray<{ connection: Connection; entityMailbox: string | null }>): ConnectionDirectory {
  const only = (links: Array<PlatformLink | null>): PlatformLink | null => {
    const usable = links.filter((l): l is PlatformLink => l !== null);
    return usable.length === 1 ? (usable[0] ?? null) : null;
  };
  return {
    mailbox: async (address) =>
      only(
        rows
          .filter((r) => r.connection.kind === "mailbox" && r.entityMailbox !== null && r.entityMailbox.toLowerCase() === address.toLowerCase())
          .map((r) => platformLinkOf(r.connection)),
      ),
    bankAccount: async (iban) =>
      only(
        rows
          .filter((r) => r.connection.kind === "bank" && r.connection.bankAccountIban !== null && compact(r.connection.bankAccountIban) === compact(iban))
          .map((r) => platformLinkOf(r.connection)),
      ),
  };
}

/** The directory of a copy that knows no link yet: every live call refuses. */
export const NO_LINKS: ConnectionDirectory = { mailbox: async () => null, bankAccount: async () => null };
