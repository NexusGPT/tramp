import type { AccountingPort, Chart, EntryDraft, EntryState, RemoteCompany, RemoteEntry, RemoteSupplier, SoftwareLink } from "./port.js";
import { SoftwareError } from "./port.js";

type Rec = Record<string, unknown>;

/** One entry as the fake software holds it: the core's pushed record, or the sync's draft with where it went. */
export type FakeEntry = Rec & { id: string };
export type FakeSyncEntry = EntryDraft & { id: string; remoteId: string; connectionId: string; remoteCompanyId: string | null; files: Array<{ fileName: string; contentType: string; size: number }> };

/** The in-memory accounting software of the tests and of a copy in fake mode (test sinks as ports.mail.sent()). */
export interface FakeAccountingPort extends AccountingPort {
  entries(): Promise<FakeEntry[]>;
  /** The entries the sync pushed (pushEntry), typed. */
  syncEntries(): Promise<FakeSyncEntry[]>;
  /** Every call: the core's push as {call, entry}; the sync's calls as {call, connectionId, remoteCompanyId}. */
  recorded(): Promise<Rec[]>;
  /** The next push writes the entry, then throws: the service stops after the software wrote (SYNC-HR-01). */
  crashAfterNextPush(): Promise<void>;
  /** A supplier as the software holds it, kept as given; a `connectionId` ties it to one company (SYNC-HR-08). */
  setRemoteSupplier(s: Rec): Promise<void>;
  setCompanies(connectionId: string, companies: RemoteCompany[]): Promise<void>;
  setChart(connectionId: string, chart: Chart): Promise<void>;
  setLockDate(connectionId: string, date: string | null): Promise<void>;
  /** An account the software archived: an entry naming it is refused with the software's message (SYNC-07). */
  archiveAccount(connectionId: string, accountRef: string, archived: boolean): Promise<void>;
}

const copy = <T>(v: T): T => structuredClone(v);
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function fakeAccountingPort(): FakeAccountingPort {
  const held: FakeEntry[] = [];
  const calls: Rec[] = [];
  const suppliers: Rec[] = [];
  const companies = new Map<string, RemoteCompany[]>();
  const charts = new Map<string, Chart>();
  const lockDates = new Map<string, string | null>();
  const archived = new Set<string>();
  let crashNext = false;
  let counter = 0;

  const note = (call: string, link: SoftwareLink) => calls.push({ call, connectionId: link.connectionId, remoteCompanyId: link.remoteCompanyId });
  const synced = () => held.filter((e) => typeof e.connectionId === "string") as unknown as FakeSyncEntry[];
  const ofCompany = (link: SoftwareLink) => synced().filter((e) => e.connectionId === link.connectionId);
  /** Holds the entry FIRST, then crashes when asked: the software wrote it, the caller never heard back. */
  const write = (entry: FakeEntry) => {
    held.push(entry);
    if (crashNext) {
      crashNext = false;
      throw new Error("the service stopped after the software wrote the entry (fake crashAfterNextPush)");
    }
  };

  return {
    async push(entry) {
      counter += 1;
      const id = `fake-acc-${counter}`;
      calls.push({ call: "push", entry: copy(entry) });
      write({ ...copy(entry), id });
      return { remoteId: id };
    },
    remoteSuppliers: async () => copy(suppliers),
    listCompanies: async (link) => (note("listCompanies", link), copy(companies.get(link.connectionId) ?? [{ remoteId: "1", name: "Main company" }])),
    readChart: async (link) => (note("readChart", link), copy(charts.get(link.connectionId) ?? { lists: [], journals: [] })),
    readLockDate: async (link) => (note("readLockDate", link), lockDates.get(link.connectionId) ?? null),
    async readSuppliers(link): Promise<RemoteSupplier[]> {
      note("readSuppliers", link);
      return suppliers
        .filter((s) => s.connectionId === undefined || s.connectionId === link.connectionId)
        .map((s, i) => ({ remoteId: text(s.remoteId) ?? `res.partner,${101 + i}`, name: String(s.name), iban: text(s.iban), email: text(s.email) }));
    },
    async findEntry(link, reference): Promise<RemoteEntry | null> {
      note("findEntry", link);
      const found = ofCompany(link).find((e) => e.reference === reference);
      return found ? { remoteId: found.id, remoteLink: `fake://${link.connectionId}/${found.id}` } : null;
    },
    async pushEntry(link, entry) {
      note("pushEntry", link);
      const refused = entry.lines.find((l) => l.accountRef !== null && archived.has(`${link.connectionId}|${l.accountRef}`));
      if (refused) throw new SoftwareError(`The account ${refused.accountRef} is archived`);
      counter += 1;
      const id = `fake-acc-${counter}`;
      write({ ...copy(entry), id, remoteId: id, connectionId: link.connectionId, remoteCompanyId: link.remoteCompanyId, files: [] });
      return { remoteId: id, remoteLink: `fake://${link.connectionId}/${id}` };
    },
    async attachFile(link, remoteId, file) {
      note("attachFile", link);
      const entry = ofCompany(link).find((e) => e.id === remoteId);
      if (!entry) throw new SoftwareError(`no entry ${remoteId}`);
      entry.files.push({ fileName: file.fileName, contentType: file.contentType, size: file.bytes.byteLength });
    },
    async readEntryState(link, remoteIds) {
      note("readEntryState", link);
      const out: Record<string, EntryState> = {};
      for (const id of remoteIds) out[id] = ofCompany(link).some((e) => e.id === id) ? "present" : "deleted";
      return out;
    },
    async deleteEntry(link, input) {
      if (typeof link !== "string") note("deleteEntry", link);
      const id = typeof link === "string" ? link : input?.remoteId;
      const at = held.findIndex((e) => e.id === id);
      if (at >= 0) held.splice(at, 1);
    },
    entries: async () => copy(held),
    syncEntries: async () => copy(synced()),
    recorded: async () => copy(calls),
    crashAfterNextPush: async () => void (crashNext = true),
    setRemoteSupplier: async (s) => void suppliers.push(copy(s)),
    setCompanies: async (connectionId, list) => void companies.set(connectionId, copy(list)),
    setChart: async (connectionId, chart) => void charts.set(connectionId, copy(chart)),
    setLockDate: async (connectionId, date) => void lockDates.set(connectionId, date),
    archiveAccount: async (connectionId, accountRef, on) => void (on ? archived.add(`${connectionId}|${accountRef}`) : archived.delete(`${connectionId}|${accountRef}`)),
  };
}
