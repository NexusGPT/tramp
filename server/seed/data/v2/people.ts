import type { Person } from "@tramp/contracts";
import type { SeedRecords } from "../../kit.js";
import { at } from "../../kit.js";
import { AURORE, LUMEN, ORG } from "../group.js";
import { P } from "./ids.js";

/**
 * The people version 2 adds to the demo group (invented); the suppliers come with their journeys (steps*.ts). Version 1's person store knows three
 * roles (member, finance lead, accountant): the version 2 base role "employee" has no column yet, so Lucas,
 * Inès Lambert and Julien are members of their one centre here, and their intended base role and manager are
 * written in missing-stores.ts (person_role, reports_to) until the store lands (contract-fix-v2).
 */
const CREATED = at("2026-11-02", "09:00");

function person(id: string, name: string, email: string, access: Person["access"], jobTitle: string | null): Person {
  return { id, organisationId: ORG, name, email, status: "active", access, jobTitle, createdAt: CREATED };
}

const memberOf = (entityId: string): Person["access"] => ({ role: "member", scope: { kind: "entities", entityIds: [entityId] } });

export function v2People(): Partial<SeedRecords> {
  return {
    people: [
      person(P.lucas, "Lucas Martin", "lucas@centres-example.test", memberOf(LUMEN), "Sales"),
      person(P.inesDubois, "Inès Dubois", "ines.dubois@centres-example.test", memberOf(LUMEN), "Team lead"),
      // SEC-1.2 invites this person; run `npm run seed:v2 -- --leave-out per_ines01` to walk SEC-1 from the start.
      person(P.inesLambert, "Inès Lambert", "ines@groupe-aurore.example", memberOf(AURORE), "Operations"),
      person(P.julien, "Julien Peeters", "julien@centres-example.test", memberOf(AURORE), "Trainer"),
      person(P.nora, "Nora Willems", "nora@centres-example.test", memberOf(AURORE), "Operations lead"),
      person(P.julie, "Julie Renard", "julie@centres-example.test", memberOf(LUMEN), "Centre assistant"),
      person(P.nadia, "Nadia Peeters", "nadia@fiduciaire-meuse.example", { role: "accountant", scope: { kind: "organisation" } }, "Fiduciaire Meuse"),
    ],
  };
}

/** Version 2's side table rows in version 1's tables: Inès Lambert's iPhone (APP-1.1 "her iPhone ← seed"). */
export interface SideRows {
  table: string;
  columns: string[];
  rows: unknown[][];
}

export function v2DeviceRows(): SideRows {
  const when = at("2026-11-03", "08:30");
  return {
    table: "device_registration",
    columns: ["person_id", "device_id", "push_token", "platform", "environment", "registered_at", "updated_at"],
    rows: [[P.inesLambert, "TEST-IPHONE-INES-01", "7e57".repeat(16), "ios", "sandbox", when, when]],
  };
}
