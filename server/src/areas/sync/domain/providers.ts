/** The softwares tramp talks to through the accounting port (spec SYNC-01, SYNC-20). */
export const DIRECT_PROVIDERS: ReadonlySet<string> = new Set(["odoo", "exact_online", "xero", "quickbooks_online"]);

/** The connections that work through files (SYNC-24, SYNC-25) or a program (SYNC-28 to SYNC-32), never the port. */
export const FILE_PROVIDERS: ReadonlySet<string> = new Set(["file", "sftp"]);
