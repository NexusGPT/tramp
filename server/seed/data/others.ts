import type { Bill, Entity, Organisation, Person, Supplier } from "@tramp/contracts";
import { doc, mv, surePair } from "../build.js";
import type { SeedRecords } from "../kit.js";
import { at, eur, openItem, read } from "../kit.js";
import { IBAN } from "./group.js";

/**
 * The two other organisations of the seed (contracts/examples getBill.blocked-needs-second-finance-lead.json,
 * getBill.alone.json, getMe.alone.json): a team company (one entity, a finance lead and a member) whose only
 * finance lead added a bill of €500 or more, so it waits for a second one; and a one-person company with no
 * bank or mailbox (photos and files only) whose owner approves alone. Names the examples do not give are TEST.
 */
const CREATED = at("2026-10-01", "09:00");
const TEAM_ORG = "org_team00001";
const TEAM = "ent_team00001";
const SOLO_ORG = "org_solo00001";
const SOLO = "ent_solo00001";
const TEAM_IBAN = "BE00 0000 0002 0001";

const org = (id: string, name: string): Organisation => ({ id, name, hasSubsidiaries: false, entityWordSingular: "Company", entityWordPlural: "Companies", createdAt: CREATED });

function company(id: string, organisationId: string, name: string, mailbox: string | null, iban: string | null): Entity {
  return {
    id, organisationId, name, mailbox, bankAccounts: iban ? [{ iban, bank: "kbc", label: "KBC 0001" }] : [], approvalThreshold: eur(50000),
    chaseRemindEveryDays: 5, chaseHandOverAfterDays: 14, sheetLanguage: "nl", createdAt: CREATED,
  };
}

const person = (id: string, organisationId: string, name: string, email: string, access: Person["access"], jobTitle: string | null): Person => ({
  id, organisationId, name, email, status: "active", access, jobTitle, createdAt: CREATED,
});

/**
 * The examples give these bills the group's Delvaux supplier; a supplier belongs to ONE organisation, and the
 * journeys need exactly one Delvaux bill in the database (docs/CONTRACT.md JR8), so each company has its own
 * TEST carrier with the same bill values.
 */
const carrier = (id: string, organisationId: string): Supplier => ({
  id, organisationId, name: "TEST Transports Lambert BV", email: "facturatie@transports-lambert.example", emailDomains: ["transports-lambert.example"], knownIbans: [IBAN.delvauxOld],
});

/** The bill of the examples (Delvaux's values, the company's own carrier), added from a photo by `createdBy`. */
function delvauxBill(id: string, entityId: string, supplierId: string, createdBy: string): Bill {
  return {
    id, entityId, supplierId, number: "DT-2026-118", total: eur(163346), vat: eur(28349), issuedOn: "2026-11-12", dueOn: "2026-12-12",
    iban: IBAN.delvauxNew, reference: "+++118/2026/11845+++", fileKey: `${entityId}/${id}/DT-2026-118.png`, source: "photo", stage: "to_approve",
    createdBy, createdAt: at("2026-11-13", "09:10"),
  };
}

export function otherOrganisationRecords(): Partial<SeedRecords> {
  const team = { entityId: TEAM, accountIban: TEAM_IBAN };
  return {
    organisations: [org(TEAM_ORG, "Bureau Verhaegen"), org(SOLO_ORG, "Atelier Martin")],
    entities: [company(TEAM, TEAM_ORG, "Bureau Verhaegen", "bureau@verhaegen-example.test", TEAM_IBAN), company(SOLO, SOLO_ORG, "Atelier Martin", null, null)],
    people: [
      person("per_teamlead1", TEAM_ORG, "Lotte Verhaegen", "lotte@verhaegen-example.test", { role: "finance_lead", scope: { kind: "organisation" } }, "Finance"),
      person("per_teammem1", TEAM_ORG, "TEST Jonas Wouters", "jonas@verhaegen-example.test", { role: "member", scope: { kind: "entities", entityIds: [TEAM] } }, "Office manager"),
      person("per_solo0001", SOLO_ORG, "Inès Martin", "ines@solo-example.test", { role: "finance_lead", scope: { kind: "organisation" } }, null),
    ],
    connections: [
      { id: "con_teambank1", entityId: TEAM, kind: "bank", provider: "kbc", state: "connected", accessEndsOn: "2027-01-20", lastReadAt: at("2026-11-17", "09:12"), label: "BE00 •••• 0001", nexusCredentialId: null, sharedMailboxUserId: null, bankAccountIban: TEAM_IBAN },
    ],
    suppliers: [carrier("sup_teamcarr1", TEAM_ORG), carrier("sup_solocarr1", SOLO_ORG)],
    movements: [
      mv({ ...team, id: "mv_team20261105", date: "2026-11-05", time: "10:00", cents: 18950, counterparty: "TEST Koffie Bonen BV", counterpartyIban: "BE00 0000 0002 0101", structuredReference: "500211050001" }),
      mv({ ...team, id: "mv_team20261110", date: "2026-11-10", time: "13:30", cents: 32400, counterparty: "TEST Kantoor Plus NV", counterpartyIban: "BE00 0000 0002 0102" }),
    ],
    documents: [
      doc({ id: "doc_team1101", entityId: TEAM, source: "mailbox", fileName: "KB-1101.pdf", createdAt: at("2026-11-01", "08:00"), read: read({ supplier: "TEST Koffie Bonen BV", total: 18950, date: "2026-11-01", invoiceNumber: "KB-1101", reference: "+++500/2110/50001+++", iban: "BE00 0000 0002 0101" }) }),
    ],
    pairs: [surePair("pair_team20261105", "mv_team20261105", "doc_team1101", "equal structured reference and equal amount", "2026-11-05")],
    openItems: [openItem("oi_team20261110", TEAM, "mv_team20261110", "2026-11-13")],
    bills: [delvauxBill("bill_team00001", TEAM, "sup_teamcarr1", "per_teamlead1"), delvauxBill("bill_solo00001", SOLO, "sup_solocarr1", "per_solo0001")],
  };
}
