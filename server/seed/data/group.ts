import type { BankAccount, Connection, Entity, Person, Supplier } from "@tramp/contracts";
import type { SeedRecords } from "../kit.js";
import { at, eur } from "../kit.js";

/**
 * The group of the drawn screens (docs/JOURNEYS.md real-data line): organisation, its three centres, its five
 * people, its four connections and the suppliers of the drawn records. Ids, names and emails are those of
 * contracts/examples (getMe.*, listPeople.group, listConnections.group): the journeys, the high-risk rig and the
 * screens' previews read them. Every IBAN fails the mod-97 check (verify.ts refuses the seed otherwise).
 */
export const ORG = "org_demogroup";
export const AURORE = "ent_aurore01";
export const LUMEN = "ent_lumen001";
export const COBALT = "ent_cobalt01";
export const CAMILLE = "per_camille1";
export const MARC = "per_marc0001";
export const SOFIA = "per_sofia001";
export const YANN = "per_yann0001";
export const ACCOUNTANT = "per_account1";

/** The fake bank's Aurore account (server/src/adapters/bank/fake-feed.ts FAKE_AURORE_IBAN): one book, one IBAN. */
export const AURORE_IBAN = "BE12 3456 7890 2204";
export const LUMEN_IBAN = "BE68 7700 0000 5530";
export const COBALT_IBAN = "BE90 7300 0000 7781";

const account = (iban: string, bank: BankAccount["bank"], label: string): BankAccount => ({ iban, bank, label });
const CREATED = at("2026-09-01", "10:00");

function centre(id: string, name: string, mailbox: string, accounts: BankAccount[]): Entity {
  return {
    id, organisationId: ORG, name, mailbox, bankAccounts: accounts, approvalThreshold: eur(50000),
    chaseRemindEveryDays: 5, chaseHandOverAfterDays: 14, sheetLanguage: "fr", createdAt: CREATED,
  };
}

function person(id: string, name: string, email: string, access: Person["access"], jobTitle: string): Person {
  return { id, organisationId: ORG, name, email, status: "active", access, jobTitle, createdAt: CREATED };
}

const member = (entityId: string): Person["access"] => ({ role: "member", scope: { kind: "entities", entityIds: [entityId] } });

function link(c: Omit<Connection, "nexusCredentialId" | "sharedMailboxUserId" | "bankAccountIban"> & { iban?: string }): Connection {
  const { iban, ...rest } = c;
  // No platform credential in the seed: a live mail or bank call on a demo link refuses (docs/DIGEST.md traps 1, 2, 16).
  return { ...rest, nexusCredentialId: null, sharedMailboxUserId: null, bankAccountIban: iban ?? null };
}

function supplier(id: string, name: string, email: string | null, domains: string[], knownIbans: string[]): Supplier {
  return { id, organisationId: ORG, name, email, emailDomains: domains, knownIbans };
}

/** Counterparty IBANs of the drawn suppliers (fake-feed.ts and the getBill / getMovement examples). */
export const IBAN = {
  garageNordique: "BE55 0000 0000 4404",
  cabinetAlpha: "BE20 0000 0000 2291",
  studioQuartz: "BE47 0000 0000 6675",
  hendrickx: "BE83 0000 0000 9753",
  lumierePrint: "BE40 0000 0000 1180",
  delvauxOld: "BE71 0961 2345 6760",
  delvauxNew: "BE34 0019 9471 8821",
  elecBenelux: "BE62 5100 0754 7060",
  brasserie: "BE09 0000 0000 5530",
  papeterie: "BE30 0000 0000 0118",
} as const;

export function groupRecords(): Partial<SeedRecords> {
  return {
    organisations: [{ id: ORG, name: "Groupe Aurore", hasSubsidiaries: true, entityWordSingular: "Centre", entityWordPlural: "Centres", createdAt: CREATED }],
    entities: [
      centre(AURORE, "Centre Aurore", "aurore@centres-example.test", [account(AURORE_IBAN, "bnp_paribas_fortis", "BNP 2204")]),
      centre(LUMEN, "Centre Lumen", "lumen@centres-example.test", [account(LUMEN_IBAN, "belfius", "Belfius 5530")]),
      centre(COBALT, "Centre Cobalt", "cobalt@centres-example.test", [account(COBALT_IBAN, "kbc", "KBC 7781")]),
    ],
    people: [
      person(CAMILLE, "Camille Lefèvre", "camille@centres-example.test", member(AURORE), "Centre manager"),
      person(MARC, "Marc Dumont-Vanderstraeten", "marc@centres-example.test", { role: "finance_lead", scope: { kind: "organisation" } }, "Parent finance"),
      person(SOFIA, "Sofia Peeters", "sofia@centres-example.test", member(LUMEN), "Centre manager"),
      person(YANN, "Yann Claes", "yann@centres-example.test", member(COBALT), "Centre manager"),
      person(ACCOUNTANT, "Accountant", "accountant@fiduciaire-example.test", { role: "accountant", scope: { kind: "organisation" } }, "Reads only · month export"),
    ],
    connections: [
      link({ id: "con_aurorebank", entityId: AURORE, kind: "bank", provider: "bnp_paribas_fortis", state: "connected", accessEndsOn: "2027-02-12", lastReadAt: at("2026-11-17", "09:12"), label: "BE12 •••• 2204", iban: AURORE_IBAN }),
      link({ id: "con_auroremail", entityId: AURORE, kind: "mailbox", provider: "outlook", state: "connected", accessEndsOn: null, lastReadAt: at("2026-11-17", "09:00"), label: "aurore@" }),
      link({ id: "con_lumenbank", entityId: LUMEN, kind: "bank", provider: "belfius", state: "ends_soon", accessEndsOn: "2026-11-22", lastReadAt: at("2026-11-17", "09:12"), label: "BE68 •••• 5530", iban: LUMEN_IBAN }),
      link({ id: "con_lumenmail", entityId: LUMEN, kind: "mailbox", provider: "gmail", state: "connected", accessEndsOn: null, lastReadAt: at("2026-11-17", "09:00"), label: "lumen@" }),
    ],
    suppliers: [
      supplier("sup_garagenord", "Garage Nordique", "invoices@garagenordique.test", ["garagenordique.test"], [IBAN.garageNordique]),
      supplier("sup_cabalpha1", "Cabinet Alpha", "factures@cabinet-alpha.example", ["cabinet-alpha.example"], [IBAN.cabinetAlpha]),
      supplier("sup_studioqz1", "Studio Quartz Architecture & Intérieur", "compta@studio-quartz.example", ["studio-quartz.example"], [IBAN.studioQuartz]),
      supplier("sup_hendrick1", "Hendrickx Print", "facturen@hendrickx-print.example", ["hendrickx-print.example"], [IBAN.hendrickx]),
      supplier("sup_lumprint1", "Lumiere Print BV", "invoices@lumiere-print.example", ["lumiere-print.example"], [IBAN.lumierePrint]),
      supplier("sup_delvaux01", "Delvaux Transport & Logistique BVBA", "facturatie@delvaux-transport.example", ["delvaux-transport.example"], [IBAN.delvauxOld]),
      supplier("sup_elecbenel", "Elec Benelux Energie NV", "billing@elec-benelux.example", ["elec-benelux.example"], [IBAN.elecBenelux]),
      supplier("sup_brasslum1", "Brasserie Lumen & Fils Distribution SRL", "factures@brasserie-lumen.example", ["brasserie-lumen.example"], [IBAN.brasserie]),
      supplier("sup_papouest1", "Papeterie Ouest", "factures@papeterie-ouest.example", ["papeterie-ouest.example"], [IBAN.papeterie]),
    ],
  };
}
