import { V2 } from "@tramp/contracts";
import { z } from "zod";
import { ENTITY_COUNTRY, ENTITY_HOME_CURRENCY } from "../columns.js";

const Account = z.object({ iban: z.string(), bank: z.string(), label: z.string(), currency: V2.CurrencyCode.optional() });
const opt = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional();

/** One entity row as `to_jsonb(e)`: the version 1 columns and the 5.2 columns of migration 0004. */
const Raw = z.object({
  id: z.string(),
  organisation_id: z.string(),
  name: z.string(),
  mailbox: z.string().nullable(),
  bank_accounts: z.array(Account),
  approval_threshold_cents: z.number().int(),
  approval_threshold_currency: V2.CurrencyCode,
  created_at: z.string(),
  legal_name: opt(z.string()),
  trade_name: opt(z.string()),
  description: opt(z.string()),
  country: opt(z.string()),
  enterprise_number: opt(z.string()),
  vat_number: opt(z.string()),
  address: opt(z.object({ street: z.string(), postcode: z.string(), city: z.string() })),
  year_founded: opt(z.number().int()),
  website: opt(z.string()),
  parent_entity_id: opt(z.string()),
  ownership: opt(z.enum(["parent", "subsidiary", "sister", "branch"])),
  is_primary: opt(z.boolean()),
  home_currency: opt(V2.CurrencyCode),
  allowed_currencies: opt(z.array(V2.CurrencyCode)),
  paying_accounts: opt(z.record(z.string(), z.string())),
});

export interface EntityView {
  id: string;
  organisationId: string;
  name: string;
  mailbox: string | null;
  bankAccounts: Array<{ iban: string; bank: string; label: string; currency: string }>;
  approvalThreshold: { cents: number; currency: string };
  legalName: string;
  tradeName: string | null;
  description: string | null;
  country: string;
  enterpriseNumber: string | null;
  vatNumber: string | null;
  address: { street: string; postcode: string; city: string } | null;
  yearFounded: number | null;
  website: string | null;
  parentEntityId: string | null;
  ownership: "parent" | "subsidiary" | "sister" | "branch" | null;
  isPrimary: boolean;
  homeCurrency: string;
  allowedCurrencies: string[];
  payingAccounts: Record<string, string>;
  peopleCount: number;
  links: Array<{ kind: string; provider: string; state: string }>;
  createdAt: string;
}

/**
 * The ONE primary entity of an organisation (5.2 is_primary, 5.3 organisation.primary_entity_id; rule 10), chosen in
 * entity-read.ts: the organisation's primary_entity_id; else the first created entity flagged is_primary; else (the
 * demo seed marks none) the first created, which is the sign-up entity. Two flags never make two primaries.
 */
export interface PrimaryFacts { primaryId: string }

export function viewOf(raw: Record<string, unknown>, extra: PrimaryFacts & { peopleCount: number; links: EntityView["links"] }): EntityView {
  const e = Raw.parse(raw);
  const homeCurrency = e.home_currency ?? ENTITY_HOME_CURRENCY;
  const allowed = e.allowed_currencies ?? [homeCurrency];
  return {
    id: e.id,
    organisationId: e.organisation_id,
    name: e.name,
    mailbox: e.mailbox,
    bankAccounts: e.bank_accounts.map((a) => ({ iban: a.iban, bank: a.bank, label: a.label, currency: a.currency ?? "EUR" })),
    approvalThreshold: { cents: e.approval_threshold_cents, currency: e.approval_threshold_currency },
    legalName: e.legal_name ?? e.name,
    tradeName: e.trade_name ?? null,
    description: e.description ?? null,
    country: e.country ?? ENTITY_COUNTRY,
    enterpriseNumber: e.enterprise_number ?? null,
    vatNumber: e.vat_number ?? null,
    address: e.address ?? null,
    yearFounded: e.year_founded ?? null,
    website: e.website ?? null,
    parentEntityId: e.parent_entity_id ?? null,
    ownership: e.ownership ?? null,
    isPrimary: e.id === extra.primaryId,
    homeCurrency,
    allowedCurrencies: allowed.includes(homeCurrency) ? allowed : [homeCurrency, ...allowed],
    payingAccounts: e.paying_accounts ?? {},
    peopleCount: extra.peopleCount,
    links: extra.links,
    createdAt: e.created_at,
  };
}
