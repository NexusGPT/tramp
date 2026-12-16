import { describe, expect, it } from "vitest";
import { Access, RIGHTS, Role, can, entitiesInScope, isGroupShown, isLonePersonMode } from "../src/index.js";
import type { ScopedEntity, ScopedPerson } from "../src/index.js";

/**
 * Logic probes of the organisation model (docs/CONTRACT.md "## Organisation model"), on the demo group of
 * docs/JOURNEYS.md (Centre Aurore, Lumen, Cobalt; Camille member of Aurore, Marc finance lead) plus a second
 * organisation, the team company. High-risk rows: "bank data shown to the wrong person" and "the approve-alone
 * rule leaking into a team". Each was seen red once with its rule broken (docs/lanes/contract.result.md).
 */
const GROUP = "org_demogroup";
const TEAM = "org_teamco001";
const entities: ScopedEntity[] = [
  { id: "ent_aurore01", organisationId: GROUP },
  { id: "ent_lumen001", organisationId: GROUP },
  { id: "ent_cobalt01", organisationId: GROUP },
  { id: "ent_team00001", organisationId: TEAM },
];
const person = (id: string, organisationId: string, access: Access, status: ScopedPerson["status"] = "active"): ScopedPerson => ({
  id,
  organisationId,
  status,
  access,
});
const camille = person("per_camille1", GROUP, { role: "member", scope: { kind: "entities", entityIds: ["ent_aurore01"] } });
const marc = person("per_marc0001", GROUP, { role: "finance_lead", scope: { kind: "organisation" } });
const accountant = person("per_account1", GROUP, { role: "accountant", scope: { kind: "organisation" } });
const teamMember = person("per_teammem1", TEAM, { role: "member", scope: { kind: "organisation" } });

describe("entitiesInScope: the one function every query uses", () => {
  it("CT-026 Camille (member of Aurore) sees Aurore only, never Lumen or Cobalt", () => {
    expect(entitiesInScope(camille, entities)).toEqual(["ent_aurore01"]);
  });
  it("CT-027 Marc (finance lead) and the accountant see every entity of the group, none of the team company", () => {
    expect(entitiesInScope(marc, entities)).toEqual(["ent_aurore01", "ent_lumen001", "ent_cobalt01"]);
    expect(entitiesInScope(accountant, entities)).toEqual(["ent_aurore01", "ent_lumen001", "ent_cobalt01"]);
  });
  it("CT-028 a person of the team company sees none of the group, even with a whole-organisation scope", () => {
    expect(entitiesInScope(teamMember, entities)).toEqual(["ent_team00001"]);
  });
  it("CT-029 a member whose scope names an entity of another organisation does not get it", () => {
    const crafted = person("per_crafted1", TEAM, { role: "member", scope: { kind: "entities", entityIds: ["ent_aurore01", "ent_team00001"] } });
    expect(entitiesInScope(crafted, entities)).toEqual(["ent_team00001"]);
  });
  it("CT-030 a removed person sees nothing", () => {
    expect(entitiesInScope({ ...marc, status: "removed" }, entities)).toEqual([]);
  });
});

describe("role and scope as one value", () => {
  it("CT-031 a finance lead or accountant scoped to named entities cannot be built", () => {
    for (const role of ["finance_lead", "accountant"] as const) {
      expect(Access.safeParse({ role, scope: { kind: "entities", entityIds: ["ent_aurore01"] } }).success).toBe(false);
    }
  });
  it("CT-032 a member with an empty entity list cannot be built", () => {
    expect(Access.safeParse({ role: "member", scope: { kind: "entities", entityIds: [] } }).success).toBe(false);
  });
  it("CT-033 an unknown role is refused, never coerced", () => {
    expect(Role.safeParse("owner").success).toBe(false);
    expect(Role.safeParse("Finance_lead").success).toBe(false);
  });
});

describe("lone-person mode: exactly one active approver", () => {
  it("CT-034 the one-person company is alone", () => {
    expect(isLonePersonMode([marc])).toBe(true);
  });
  it("CT-035 an accountant does not count: one approver + an accountant is still alone", () => {
    expect(isLonePersonMode([marc, accountant])).toBe(true);
  });
  it("CT-036 the team company (a member and a finance lead) is NOT alone", () => {
    expect(isLonePersonMode([teamMember, { ...marc, organisationId: TEAM }])).toBe(false);
  });
  it("CT-037 an invited person who never signed in, or a removed one, does not count", () => {
    expect(isLonePersonMode([marc, { ...camille, status: "invited" }])).toBe(true);
    expect(isLonePersonMode([marc, { ...camille, status: "removed" }])).toBe(true);
  });
  it("CT-038 nobody active is not lone mode", () => {
    expect(isLonePersonMode([])).toBe(false);
  });
});

describe("rights", () => {
  it("CT-039 the accountant may read and export, and is refused approve, pay, send and rule changes", () => {
    expect(can(accountant, "read", false)).toBe(true);
    expect(can(accountant, "export_month", false)).toBe(true);
    for (const a of ["approve_bill", "pay_bill", "send_request", "change_rules", "invite_person"] as const) {
      expect(can(accountant, a, false)).toBe(false);
      expect(can(accountant, a, true)).toBe(false);
    }
  });
  it("CT-040 a member may not change rules, invite or add an entity; the lone person may", () => {
    for (const a of ["change_rules", "invite_person", "add_entity"] as const) {
      expect(can(camille, a, false)).toBe(false);
      expect(can(camille, a, true)).toBe(true);
    }
  });
  it("CT-041 only an active person has any right", () => {
    expect(can({ ...marc, status: "invited" }, "read", false)).toBe(false);
    expect(can({ ...marc, status: "removed" }, "read", true)).toBe(false);
  });
  it("CT-042 the rights table is total over every role", () => {
    expect(Object.keys(RIGHTS).sort()).toEqual([...Role.options].sort());
  });
});

describe("Group shown only with two or more entities", () => {
  it("CT-043 1 entity: hidden; 2 and 3: shown", () => {
    expect(isGroupShown(1)).toBe(false);
    expect(isGroupShown(2)).toBe(true);
    expect(isGroupShown(3)).toBe(true);
  });
});
