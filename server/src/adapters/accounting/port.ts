/**
 * The `accounting` port (docs/spec/accounting-sync.md section 6, "The accounting port", owned by svc-sync): one
 * interface for every accounting software. The live port picks a connector by the connection's provider
 * (odoo, exact_online, xero, quickbooks_online); the fake port is the in-memory software of the tests.
 * A connector that cannot do an operation throws NotSupported; the area shows it as such.
 * Amounts cross this port as plain decimal text ("1731.40"), built from integer cents, never from a float.
 */
export type AccountingProvider = "odoo" | "exact_online" | "xero" | "quickbooks_online" | "file" | "interface" | "sftp";

/** One link to the software, as the sync area reads it from the connection row (the secret already opened). */
export interface SoftwareLink {
  connectionId: string;
  provider: AccountingProvider;
  /** Odoo company id, Exact division, Xero tenant id, QuickBooks realm id; null before the company pick. */
  remoteCompanyId: string | null;
  /** Odoo only: the server's address. */
  baseUrl: string | null;
  /** The opened stored secret (JSON text: Odoo {database, user, key}; the others {accessToken}). Never logged. */
  credential: string | null;
}

export type RemoteCompany = { remoteId: string; name: string };
export type ChartOption = { remoteId: string; code: string; name: string };

/** One list of the software's chart: the ledger accounts, VAT codes, cost centres or a custom field. */
export interface ChartList {
  kind: "ledger_account" | "vat_code" | "cost_centre" | "project" | "custom";
  remoteId: string;
  name: string;
  options: ChartOption[];
}

export interface Chart {
  lists: ChartList[];
  journals: Array<{ remoteId: string; name: string; type: string }>;
}

export interface RemoteSupplier {
  remoteId: string;
  name: string;
  iban: string | null;
  email: string | null;
}

export interface EntryLine {
  amount: string;
  /** The software's id of the ledger account (field_option.external_ref without its "<provider>:" head). */
  accountRef: string | null;
  memo: string | null;
  /** The tramp subject of the line (a movement or a movement line): goes into the line's name. */
  subjectId: string;
}

/** One entry of the books, built from one tramp subject (SYNC-04). */
export interface EntryDraft {
  entryKind: "journal_entry" | "expense" | "supplier_bill" | "transfer";
  /** "tramp <subject id>": the key the next run looks the entry up by (SYNC-HR-01). */
  reference: string;
  date: string;
  currency: string;
  /** The total of the lines, as decimal text. */
  amount: string;
  direction: "out" | "in";
  partnerName: string | null;
  memo: string | null;
  journalRef: string | null;
  /** The account the money left or reached (card or bank), when a setting names one. */
  counterAccountRef: string | null;
  lines: EntryLine[];
}

export interface FileToAttach {
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}

export interface RemoteEntry {
  remoteId: string;
  remoteLink: string | null;
}

export type EntryState = "present" | "changed" | "deleted";

/** What each connector does with one software (Odoo, Exact Online, Xero, QuickBooks). */
export interface Connector {
  listCompanies(link: SoftwareLink): Promise<RemoteCompany[]>;
  readChart(link: SoftwareLink): Promise<Chart>;
  readSuppliers(link: SoftwareLink): Promise<RemoteSupplier[]>;
  /** The last closed date of the company, or null when the books have none. */
  readLockDate(link: SoftwareLink): Promise<string | null>;
  /** The entry whose reference is exactly this one, or null. */
  findEntry(link: SoftwareLink, reference: string): Promise<RemoteEntry | null>;
  pushEntry(link: SoftwareLink, entry: EntryDraft): Promise<RemoteEntry>;
  attachFile(link: SoftwareLink, remoteId: string, file: FileToAttach): Promise<void>;
  readEntryState(link: SoftwareLink, remoteIds: readonly string[]): Promise<Record<string, EntryState>>;
  deleteEntry(link: SoftwareLink, input: { remoteId: string; date: string }): Promise<void>;
}

type Rec = Record<string, unknown>;

/**
 * ports.accounting (CORE-SEAMS-V2: the accounting port is svc-sync's): the connector operations, plus the core's two
 * calls (push one entry, read the software's suppliers) and the fake's test hooks (absent on the live port).
 * deleteEntry with one remote id is the fake's "the software's own user deleted it".
 */
export interface AccountingPort extends Omit<Connector, "deleteEntry"> {
  deleteEntry(link: SoftwareLink | string, input?: { remoteId: string; date: string }): Promise<void>;
  push(entry: Rec): Promise<{ remoteId: string }>;
  remoteSuppliers(): Promise<Rec[]>;
  entries?(): Promise<Array<Rec & { id: string }>>;
  recorded?(): Promise<Rec[]>;
  crashAfterNextPush?(): Promise<void>;
  setRemoteSupplier?(supplier: Rec): Promise<void>;
}

export { NotSupported, SoftwareError } from "./errors.js";
