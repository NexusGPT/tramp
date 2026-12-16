import { Connection } from "@tramp/contracts";
import { brusselsDateTime } from "../ports/clock.js";
import { directoryOf } from "../ports/connections.js";
import type { ConnectionDirectory } from "../ports/platform-link.js";
import type { CoreDatabase } from "./database.js";

/**
 * The platform link of each mailbox and bank account, read from the connection rows AT EACH CALL (a link renewed
 * or ended a minute ago counts at once). Each row is parsed by the contract's Connection schema; the rule itself
 * is `directoryOf` (server/src/ports/connections.ts): a link names its own credential, never a fallback.
 * Wiring: `buildPorts(env, { connections: connectionDirectoryOf(db) })` in main.ts (the contract lane's file).
 */
export function connectionDirectoryOf(db: CoreDatabase): ConnectionDirectory {
  const rows = async () => {
    const found = await db.pool.query<Record<string, unknown>>(
      `SELECT c.id, c.entity_id, c.kind, c.provider, c.state, to_char(c.access_ends_on, 'YYYY-MM-DD') AS access_ends_on,
              c.last_read_at, c.label, c.nexus_credential_id, c.shared_mailbox_user_id, c.bank_account_iban, e.mailbox
       FROM connection c JOIN entity e ON e.id = c.entity_id`,
    );
    return found.rows.map((r) => ({
      connection: Connection.parse({
        id: r.id,
        entityId: r.entity_id,
        kind: r.kind,
        provider: r.provider,
        state: r.state,
        accessEndsOn: r.access_ends_on,
        lastReadAt: r.last_read_at instanceof Date ? brusselsDateTime(r.last_read_at) : null,
        label: r.label,
        nexusCredentialId: r.nexus_credential_id,
        sharedMailboxUserId: r.shared_mailbox_user_id,
        bankAccountIban: r.bank_account_iban,
      }),
      entityMailbox: typeof r.mailbox === "string" ? r.mailbox : null,
    }));
  };
  return {
    mailbox: async (address) => directoryOf(await rows()).mailbox(address),
    bankAccount: async (iban) => directoryOf(await rows()).bankAccount(iban),
  };
}
