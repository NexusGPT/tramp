import type {
  Approval,
  Bill,
  Connection,
  Document,
  Duplicate,
  Entity,
  IsoDate,
  IsoDateTime,
  Money,
  Movement,
  OpenItem,
  Organisation,
  Pair,
  PaymentOrder,
  Person,
  ReadValues,
  Supplier,
  SupplierRequest,
} from "@tramp/contracts";
import { brusselsDateTime } from "../src/ports/clock.js";

/** Every record of the demo seed, store by store, in the contract's own shapes (contracts/src/stores.ts). */
export interface SeedRecords {
  organisations: Organisation[];
  entities: Entity[];
  people: Person[];
  connections: Connection[];
  suppliers: Supplier[];
  movements: Movement[];
  documents: Document[];
  pairs: Pair[];
  openItems: OpenItem[];
  requests: SupplierRequest[];
  duplicates: Duplicate[];
  bills: Bill[];
  approvals: Approval[];
  paymentOrders: PaymentOrder[];
}

export function emptyRecords(): SeedRecords {
  return {
    organisations: [], entities: [], people: [], connections: [], suppliers: [], movements: [], documents: [],
    pairs: [], openItems: [], requests: [], duplicates: [], bills: [], approvals: [], paymentOrders: [],
  };
}

/** Adds every list of `part` to `into` (one bag per organisation or per centre, merged into one seed). */
export function mergeInto(into: SeedRecords, part: Partial<SeedRecords>): SeedRecords {
  for (const key of Object.keys(part) as (keyof SeedRecords)[]) {
    const list = part[key] as unknown[] | undefined;
    if (list) (into[key] as unknown[]).push(...list);
  }
  return into;
}

/** The demo's fixed 'today', 17 Nov 2026 (docs/CONSTANTS.md C3). */
export const DEMO_TODAY: IsoDate = "2026-11-17";

export const eur = (cents: number): Money => ({ cents, currency: "EUR" });

/** A Brussels wall-clock time on a date, as an instant with its own offset (+02:00 in summer time, +01:00 after). */
export function at(date: IsoDate, hhmm = "09:00"): IsoDateTime {
  for (const offset of ["+01:00", "+02:00"]) {
    const instant = `${date}T${hhmm}:00${offset}`;
    if (brusselsDateTime(new Date(instant)) === instant) return instant;
  }
  throw new Error(`no Brussels offset gives ${date} ${hhmm}`);
}

/** Calendar date `n` days after `date` (negative: before). */
export function addDays(date: IsoDate, n: number): IsoDate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Belgian structured reference printed form: '090112233417' → '+++090/1122/33417+++'. */
export function structured(digits12: string): string {
  return `+++${digits12.slice(0, 3)}/${digits12.slice(3, 7)}/${digits12.slice(7)}+++`;
}

/** Last four characters of an IBAN, for labels: 'BE12 3456 7890 2204' → '2204'. */
export const lastFour = (iban: string): string => iban.replace(/\s/g, "").slice(-4);

/** Read values with full confidence, as a reader gives them for a clear invoice. */
export function read(v: {
  supplier: string;
  total: number;
  date: IsoDate;
  invoiceNumber?: string | null;
  reference?: string | null;
  iban?: string | null;
  vat?: number | null;
  dueOn?: IsoDate | null;
}): ReadValues {
  return {
    supplier: v.supplier,
    invoiceNumber: v.invoiceNumber ?? null,
    total: eur(v.total),
    vat: v.vat === undefined || v.vat === null ? null : eur(v.vat),
    date: v.date,
    dueOn: v.dueOn ?? null,
    reference: v.reference ?? null,
    iban: v.iban ?? null,
    confidence: { supplier: 0.98, total: 0.99, date: 0.97, reference: v.reference ? 0.96 : 0 },
  };
}

/** An open item with no chase yet and no reason: the base every open item of the seed starts from. */
export function openItem(id: string, entityId: string, movementId: string, openedOn: IsoDate): OpenItem {
  return {
    id, entityId, movementId, state: "waiting", openedOn, askedDate: null, remindersSent: 0, lastRemindedOn: null,
    handedOverOn: null, reason: null, closedAt: null, closedBy: null,
  };
}
