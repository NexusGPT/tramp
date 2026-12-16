import { AURORE, CAMILLE, LUMEN, MARC } from "../group.js";
import { MV, P, V2ID } from "./ids.js";

/**
 * Demo values of what the journeys name that has no table or column yet after 0003 (bb9fb48). The stores 0003 now
 * holds are seeded rows (spend.ts, approvals.ts, money.ts, settings.ts, steps.ts). What is left waits for 0004
 * (schema-seams-v2, docs/CORE-SEAMS-V2.md) or for a ruling; each key names the store or the column it needs.
 * No key or secret is written here: a key is read at run time from its environment variable, never from a file.
 */
export interface PendingRecord {
  id: string;
  values: Record<string, unknown>;
}

export const MISSING_STORES: Record<string, PendingRecord[]> = {
  // intake_address exists, but its purpose has no `bookings` yet (extension.md: "[proposed: TRV-02]").
  intake_address_bookings: [
    { id: "ina_aurtrips1", values: { entityId: AURORE, connectionId: "con_auroremail", purpose: "bookings", address: "aurore+voyages@centres-example.test", setBy: MARC, setOn: "2026-11-10" } },
  ],
  supplier_owner: [{ id: "sow_delvaux01", values: { supplierId: "sup_delvaux01", personId: MARC } }],
  person_role: [
    { id: "prl_lucas01", values: { personId: P.lucas, baseRole: "employee" } },
    { id: "prl_ineslam1", values: { personId: P.inesLambert, baseRole: "employee", departmentId: V2ID.depOperations, locationId: V2ID.locAuroreSite } },
    { id: "prl_julien01", values: { personId: P.julien, baseRole: "employee" } },
    { id: "prl_nadia01", values: { personId: P.nadia, baseRole: "accountant", addOn: "bookkeeper" } },
  ],
  reports_to: [
    { id: P.lucas, values: { reportsTo: P.inesDubois } },
    { id: P.inesLambert, values: { reportsTo: CAMILLE } },
    { id: P.julien, values: { reportsTo: CAMILLE } },
    { id: P.nora, values: { reportsTo: MARC } },
  ],
  slack_user: [{ id: CAMILLE, values: { slackUserId: "U02CAMILLE" } }],
  connection_accounting: [
    { id: "con_odooaur1", values: { entityId: AURORE, kind: "accounting", provider: "odoo", database: "groupe-demo", remoteCompany: "Centre Aurore", state: "linked" } },
    { id: "con_odoolum1", values: { entityId: LUMEN, kind: "accounting", provider: "odoo", database: "groupe-demo", remoteCompany: "Centre Lumen", state: "linked" } },
  ],
  connection_chat: [{ id: "con_slackaur1", values: { kind: "slack", workspace: "Aurore Group", teamId: "T01AURORE", connectedBy: MARC, connectedOn: "2026-11-16" } }],
  connection_ai_provider: [
    { id: "con_k3anth01", values: { provider: "anthropic", label: "Anthropic, group", keyHint: "TEST0001", writeAllowed: true } },
    { id: "con_k3oai01", values: { provider: "openai", label: "OpenAI, group", writeAllowed: false } },
  ],
  ai_import: [{ id: "aiir_anth1101", values: { connectionId: "con_k3anth01", month: "2026-10", importedCost: { cents: 33810, currency: "USD" }, byDepartment: { [V2ID.depSupport]: 70, [V2ID.depReports]: 30 } } }],
  movement_original_amount: [{ id: MV.cloudline, values: { originalAmount: { cents: 24000, currency: "USD" } } }],
  supplier_terms: [{ id: "sup_delvaux01", values: { termsDays: 30 } }],
};
